import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sha256 } from '../src/core/codec.mjs';
import { retainVerifiedPackage } from '../scripts/npm-release.mjs';
import { owner, member, other, memory, newRequest, read, workspace } from './fixtures.mjs';

const cliSource = resolve('src/cli.mjs');
const packageManifest = JSON.parse(readFileSync(resolve('package.json')));
const mcpSource = resolve('src/mcp/stdio.mjs');
const init = (id = 1, protocolVersion = '2025-11-25') => ({
  jsonrpc: '2.0',
  id,
  method: 'initialize',
  params: {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'fixture-client', version: '1' }
  }
});
const initialized = { jsonrpc: '2.0', method: 'notifications/initialized' };
const rpc = (id, method, params) => ({
  jsonrpc: '2.0',
  id,
  method,
  ...(params === undefined ? {} : { params })
});
const call = (id, args = {}, name = 'read_context') =>
  rpc(id, 'tools/call', { name, arguments: args });
const lines = (...messages) => messages.map((x) => JSON.stringify(x) + '\n').join('');
const cliArgs = (dir, cmd) => ['--synthetic', '--vault', dir, '--owner', owner, cmd];
const mcpArgs = (dir, id, subject = owner, selectedMember = member) => [
  '--synthetic',
  '--vault',
  dir,
  '--owner',
  subject,
  '--member',
  selectedMember,
  '--record',
  id
];
function command(bin, args, input, cwd) {
  return spawnSync(process.execPath, [bin, ...args], {
    input,
    encoding: 'utf8',
    timeout: 10000,
    cwd,
    maxBuffer: 2 * 1024 * 1024
  });
}
function cli(dir, cmd, data, bin = cliSource) {
  const r = command(bin, cliArgs(dir, cmd), data === undefined ? undefined : JSON.stringify(data));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}
function vault(t, bin = cliSource) {
  const dir = join(workspace(t), 'vault');
  cli(dir, 'init', { members: [member, other] }, bin);
  const a = cli(dir, 'create', newRequest(0, 'first', memory('fixture: prefers dewdrop tea')), bin);
  const b = cli(
    dir,
    'create',
    newRequest(1, 'second', memory('fixture: prefers river tea', other)),
    bin
  );
  return { dir, id: a.changes[0].recordId, otherId: b.changes[0].recordId };
}
function snapshot(dir) {
  return readdirSync(dir)
    .sort()
    .map((name) => [name, sha256(readFileSync(join(dir, name)))]);
}
function parsed(r, status = 0) {
  assert.equal(r.status, status, r.stderr);
  assert.equal(r.stderr, '');
  assert.ok(r.stdout.endsWith('\n'));
  return r.stdout
    .trimEnd()
    .split('\n')
    .map((s) => JSON.parse(s));
}

test('stdio lifecycle, fixed no-argument tool, errors and unchanged scoped record state', (t) => {
  const { dir, id, otherId } = vault(t);
  const before = snapshot(dir);
  const record = cli(dir, 'read', read(id));
  const requests = lines(
    rpc(0, 'tools/list'),
    init(1, '2024-11-05'),
    rpc(2, 'tools/call', { name: 'read_context' }),
    initialized,
    rpc('fixture-ping', 'ping'),
    rpc(4, 'tools/list'),
    call(5),
    call(6, { ownerId: 'fixture-owner-foreign', memberId: other, recordId: otherId }),
    call(7, {}, 'delete'),
    rpc(8, 'resources/list'),
    call(5),
    { jsonrpc: '2.0', method: 'notifications/unrecognized' },
    rpc(9, 'tools/list', { cursor: 'not-a-page' }),
    rpc(10, 'tools/call', { name: 'read_context', arguments: 'wrong' }),
    init(11),
    rpc(12, 'tools/call', { name: 'read_context' })
  );
  const messages = parsed(command(mcpSource, mcpArgs(dir, id), requests));
  assert.deepEqual(
    messages.map((x) => x.id),
    [0, 1, 2, 'fixture-ping', 4, 5, 6, 7, 8, 5, 9, 10, 11, 12]
  );
  const [
    early,
    negotiated,
    waiting,
    ping,
    list,
    ok,
    denied,
    unknownTool,
    unknownMethod,
    reused,
    page,
    badArgs,
    reinit,
    again
  ] = messages;
  assert.equal(early.error.code, -32002);
  assert.equal(waiting.error.code, -32002);
  assert.deepEqual(negotiated.result, {
    protocolVersion: '2025-11-25',
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'fundlix-pass', version: packageManifest.version }
  });
  assert.deepEqual(ping.result, {});
  assert.equal(list.result.tools.length, 1);
  assert.equal(list.result.tools[0].name, 'read_context');
  assert.deepEqual(list.result.tools[0].inputSchema, {
    type: 'object',
    additionalProperties: false
  });
  assert.equal(list.result.tools[0].annotations.readOnlyHint, true);
  assert.equal(ok.result.isError, false);
  assert.deepEqual(ok.result.structuredContent, record);
  assert.deepEqual(JSON.parse(ok.result.content[0].text), record);
  assert.equal(denied.result.isError, true);
  assert.equal(denied.result.content[0].text, 'PASS_SCOPE_DENIED');
  assert.equal(unknownTool.error.code, -32602);
  assert.equal(unknownMethod.error.code, -32601);
  assert.equal(reused.error.code, -32600);
  assert.equal(page.error.code, -32602);
  assert.equal(badArgs.error.code, -32602);
  assert.equal(reinit.error.code, -32600);
  assert.deepEqual(again.result.structuredContent, record);
  assert.doesNotMatch(JSON.stringify(messages), /river tea|fixture-member-other/u);
  assert.deepEqual(snapshot(dir), before);
});

test('stdio startup refuses foreign owner or member, unknown/deleted record and non-synthetic launch without exposing data', (t) => {
  const { dir, id, otherId } = vault(t);
  const requests = lines(init(), initialized, call(2));
  const missing = join(workspace(t), 'missing');
  const cases = [
    [mcpArgs(dir, id, 'fixture-owner-foreign'), 1],
    [mcpArgs(dir, id, owner, other), 1],
    [mcpArgs(dir, otherId), 1],
    [mcpArgs(dir, id, owner, 'fixture-member-absent'), 1],
    [mcpArgs(dir, '00000000-0000-4000-8000-000000000000'), 1],
    [mcpArgs(missing, id), 1],
    [['--real', ...mcpArgs(dir, id).slice(1)], 2]
  ];
  const before = snapshot(dir);
  for (const [args, status] of cases) {
    const r = command(mcpSource, args, requests);
    assert.equal(r.status, status, r.stderr);
    assert.equal(r.stdout, '');
    const e = JSON.parse(r.stderr);
    assert.deepEqual(Object.keys(e).sort(), ['code', 'schemaVersion']);
    assert.match(e.code, /^PASS_[A-Z_]+$/u);
    assert.doesNotMatch(r.stderr, /fixture-|dewdrop|river|vault/u);
  }
  assert.equal(existsSync(missing), false);
  assert.deepEqual(snapshot(dir), before);
  const active = cli(dir, 'read', read(id));
  cli(dir, 'delete', {
    operationId: 'tombstone',
    expectedGeneration: 2,
    recordId: id,
    memberId: member,
    expectedSha256: active.sha256
  });
  const removed = command(mcpSource, mcpArgs(dir, id), requests);
  assert.equal(removed.status, 1);
  assert.equal(removed.stdout, '');
  assert.equal(JSON.parse(removed.stderr).code, 'PASS_SCOPE_DENIED');
});

test('invalid UTF-8, malformed and oversized frames, request IDs and connection quotas fail within bounded protocol', (t) => {
  const { dir, id } = vault(t);
  const args = mcpArgs(dir, id);
  const invalid = Buffer.concat([
    Buffer.from('{not-json\n'),
    Buffer.from([0xff, 0x0a]),
    Buffer.from(
      '[]\n' + lines({ jsonrpc: '2.0', id: null, method: 'ping' }, init(), initialized, call(2))
    )
  ]);
  const response = parsed(command(mcpSource, args, invalid));
  assert.deepEqual(
    response.slice(0, 4).map((x) => x.error.code),
    [-32700, -32700, -32600, -32600]
  );
  assert.ok(response.slice(0, 4).every((x) => !Object.hasOwn(x, 'id')));
  assert.equal(response[4].result.protocolVersion, '2025-11-25');
  assert.equal(response[5].result.isError, false);
  const huge = parsed(command(mcpSource, args, 'x'.repeat(16385) + '\n' + lines(init())), 1);
  assert.deepEqual(huge, [
    { jsonrpc: '2.0', error: { code: -32700, message: 'Frame limit exceeded' } }
  ]);
  const torn = parsed(command(mcpSource, args, JSON.stringify(init())), 1);
  assert.equal(torn[0].error.code, -32700);
  const ready = lines(init(), initialized);
  const reads = Array.from({ length: 33 }, (_, i) => call(i + 2));
  const capped = parsed(command(mcpSource, args, ready + lines(...reads)));
  assert.equal(capped.filter((x) => x.result?.isError === false).length, 32);
  assert.equal(capped.at(-1).result.isError, true);
  assert.equal(capped.at(-1).result.content[0].text, 'PASS_LIMIT');
  const frames = parsed(
    command(mcpSource, args, lines(...Array.from({ length: 129 }, (_, i) => rpc(i, 'ping')))),
    1
  );
  assert.equal(frames.length, 129);
  assert.equal(frames.at(-1).error.code, -32000);
});

for (const protocolVersion of ['2025-06-18', '2025-11-25']) test(
  'strict ' + protocolVersion + ' client reads current scoped revision then refuses a tombstone',
  { timeout: 10000 },
  async (t) => {
    const { dir, id, otherId } = vault(t);
    const child = spawn(process.execPath, [mcpSource, ...mcpArgs(dir, id)], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const closed = once(child, 'close');
    t.after(() => {
      if (child.exitCode === null) child.kill();
    });
    let stderr = '';
    child.stderr.on('data', (b) => (stderr += b));
    const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function receive() {
      const next = await reader.next();
      assert.equal(next.done, false);
      return JSON.parse(next.value);
    }
    // A client supporting only this version must disconnect if the
    // negotiation response differs. Do not send initialized until matched.
    child.stdin.write(lines(init(1, protocolVersion)));
    const negotiated = await receive();
    assert.equal(negotiated.result.protocolVersion, protocolVersion);
    child.stdin.write(lines(initialized, rpc('list', 'tools/list'), call(2),
      call('foreign', { memberId: other, recordId: otherId })));
    const list = await receive();
    assert.equal(list.result.tools.length, 1);
    assert.equal(list.result.tools[0].name, 'read_context');
    const firstRead = await receive();
    const first = firstRead.result.structuredContent;
    assert.equal(first.recordId, id);
    assert.deepEqual(JSON.parse(firstRead.result.content[0].text), first);
    assert.doesNotMatch(JSON.stringify(firstRead), /river tea|fixture-member-other/u);
    const rejected = await receive();
    assert.equal(rejected.result.isError, true);
    assert.equal(rejected.result.content[0].text, 'PASS_SCOPE_DENIED');
    assert.equal(rejected.result.structuredContent, undefined);
    const updated = cli(dir, 'update', {
      operationId: 'update-synthetic',
      expectedGeneration: 2,
      recordId: id,
      expectedSha256: first.sha256,
      input: memory('fixture: prefers paper tea')
    });
    const afterUpdate = snapshot(dir);
    child.stdin.write(lines(call(3)));
    const second = (await receive()).result.structuredContent;
    assert.equal(second.revision, 2);
    assert.equal(second.sha256, updated.changes[0].sha256);
    assert.equal(second.value.text, 'fixture: prefers paper tea');
    assert.deepEqual(snapshot(dir), afterUpdate);
    cli(dir, 'delete', {
      operationId: 'remove-synthetic',
      expectedGeneration: 3,
      recordId: id,
      memberId: member,
      expectedSha256: second.sha256
    });
    const afterDelete = snapshot(dir);
    child.stdin.write(lines(call(4)));
    const gone = await receive();
    assert.equal(gone.result.isError, true);
    assert.equal(gone.result.content[0].text, 'PASS_SCOPE_DENIED');
    assert.equal(gone.result.structuredContent, undefined);
    assert.deepEqual(snapshot(dir), afterDelete);
    child.stdin.end();
    const [status] = await closed;
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
  }
);

for (const protocolVersion of ['2025-06-18', '2025-11-25']) test(
  'strict ' + protocolVersion + ' client refuses replacement even when the new vault has the same record ID',
  { timeout: 10000 },
  async (t) => {
    const { dir, id } = vault(t);
    const bundle = cli(dir, 'export', { members: [member], recordIds: [id] });
    const child = spawn(process.execPath, [mcpSource, ...mcpArgs(dir, id)], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const closed = once(child, 'close');
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let stderr = '';
    child.stderr.on('data', b => (stderr += b));
    const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function receive() {
      const next = await reader.next();
      assert.equal(next.done, false);
      return JSON.parse(next.value);
    }
    child.stdin.write(lines(init(1, protocolVersion)));
    assert.equal((await receive()).result.protocolVersion, protocolVersion);
    child.stdin.write(lines(initialized, call(2)));
    const original = (await receive()).result.structuredContent;
    assert.equal(original.value.text, 'fixture: prefers dewdrop tea');

    // Replace the path with an independently initialized synthetic vault,
    // then import/update the identical ordinary ID. A path-only reader would
    // disclose the replacement; the original directory binding must refuse.
    const displaced = dir + '-old';
    renameSync(dir, displaced);
    cli(dir, 'init', { members: [member, other] });
    const preview = cli(dir, 'preview-import', bundle);
    cli(dir, 'commit-import', {
      bundle, operationId: 'replacement-import', expectedGeneration: preview.expectedGeneration,
      previewSha256: preview.sha256
    });
    const revised = cli(dir, 'update', {
      operationId: 'replacement-update', expectedGeneration: 1, recordId: id,
      expectedSha256: original.sha256, input: memory('fixture: replacement text')
    });
    const replacement = cli(dir, 'read', read(id));
    assert.equal(replacement.sha256, revised.changes[0].sha256);
    assert.equal(replacement.recordId, original.recordId);
    assert.equal(replacement.value.text, 'fixture: replacement text');
    const oldBytes = snapshot(displaced), newBytes = snapshot(dir);
    child.stdin.write(lines(call(3)));
    const refusal = await receive();
    assert.equal(refusal.result.isError, true);
    assert.equal(refusal.result.content[0].text, 'PASS_UNSAFE_STORAGE');
    assert.equal(refusal.result.structuredContent, undefined);
    assert.doesNotMatch(JSON.stringify(refusal), /replacement text|dewdrop tea/u);
    assert.deepEqual(snapshot(displaced), oldBytes);
    assert.deepEqual(snapshot(dir), newBytes);
    child.stdin.end();
    const [status] = await closed;
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
  }
);

test(
  'actual single synthetic preview npm tarball allowlist, offline cold install and identical SDK, CLI and MCP record',
  { timeout: 30000 },
  (t) => {
    const root = workspace(t),
      consumer = join(root, 'empty-consumer'),
      packs = join(root, 'packs'),
      home = join(root, 'home');
    for (const d of [consumer, packs, home]) mkdirSync(d);
    assert.deepEqual(readdirSync(consumer), []);
    // npm otherwise walks to the nearest ancestor package. Explicit consumer
    // manifest + --prefix guarantees this is not an install into the source.
    writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}\n');
    const sourceManifest = readFileSync(resolve('package.json'));
    const userconfig = join(root, 'empty-npmrc'),
      globalconfig = join(root, 'empty-global-npmrc');
    writeFileSync(userconfig, '', { mode: 0o600 });
    writeFileSync(globalconfig, '', { mode: 0o600 });
    const env = {
      PATH: process.env.PATH,
      HOME: home,
      npm_config_userconfig: userconfig,
      npm_config_globalconfig: globalconfig,
      npm_config_cache: join(root, 'cache'),
      npm_config_offline: 'true'
    };
    function npm(args, cwd) {
      const r = spawnSync(
        'npm',
        [...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'],
        { cwd, env, encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024 }
      );
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    }
    // Deliberately put no private fixtures, credentials or build products in the
    // package. Assert the exact allowlist both via npm's plan and tar listing.
    const expected = [
      'README.md',
      'LICENSE',
      'package.json',
      'docs/records-and-sync.md',
      'docs/security.md',
      'docs/conversation-import.md',
      'docs/financial-document.md',
      'docs/task-handoff-experiment.md',
      'docs/mcp-stdio.md',
      'docs/core-quickstart.md',
      'integrations/build-hosts.mjs',
      'integrations/codex/hook.mjs',
      'integrations/opencode/index.mjs',
      'integrations/opencode/v2.mjs',
      'integrations/opencode/tui.mjs',
      'integrations/opencode/worker.mjs',
      'docs/private-hosts.md',

      'src/cli.mjs',
      'src/core/codec.mjs',
      'src/domain/records.mjs',
      'src/domain/conversation.mjs',
      'src/domain/references.mjs',
      'src/import/conversation.mjs',
      'src/import/financial-document.mjs',
      'src/import/task-handoff.mjs',
      'src/mcp/stdio.mjs',
      'src/security/sealed.mjs',
      'src/service/pass.mjs',
      'src/storage/generations.mjs',
      'src/private/cli.mjs',
      'src/private/grants.mjs',
      'src/private/delivery.mjs',
      'src/private/locale.mjs',
      'src/private/terminal.mjs',
      'src/private/vault.mjs',
      'src/private/host.mjs',
      'src/private/platform.mjs',
      'src/private/mac-storage.py',
      'src/private/setup.mjs',
      'src/private/manage.mjs',
      'src/synthetic.mjs'
    ].sort();
    const packArgs = ['pack', '--json', '--pack-destination', packs];
    const dry = JSON.parse(npm([...packArgs, '--dry-run'], process.cwd()))[0];
    assert.deepEqual(dry.files.map((x) => x.path).sort(), expected);
    assert.deepEqual(readdirSync(packs), []);
    const actual = JSON.parse(npm(packArgs, process.cwd()))[0];
    assert.deepEqual(actual.files.map((x) => x.path).sort(), expected);
    assert.equal(actual.filename, 'fundlix-pass-' + packageManifest.version + '.tgz');
    const localTarball = join(packs, actual.filename);
    const tarball = process.env.FUNDLIX_PUBLIC_TARBALL ?? localTarball;
    // A public consumer installs the downloaded registry artifact, not a
    // locally repacked substitute. Both must be byte-identical.
    assert.deepEqual(readFileSync(tarball), readFileSync(localTarball));
    const tar = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8', timeout: 10000 });
    assert.equal(tar.status, 0, tar.stderr);
    assert.deepEqual(
      tar.stdout.trimEnd().split('\n').sort(),
      expected.map((x) => 'package/' + x).sort()
    );
    npm(['--prefix', consumer, 'install', '--package-lock=false', tarball], consumer);
    assert.deepEqual(readFileSync(resolve('package.json')), sourceManifest);
    const installed = join(consumer, 'node_modules', '@fundlix', 'pass');
    const installedPackage = JSON.parse(readFileSync(join(installed, 'package.json')));
    assert.equal(installedPackage.private, false);
    assert.equal(installedPackage.publishConfig.access, 'public');
    assert.equal(installedPackage.publishConfig.tag, 'next');
    assert.equal(installedPackage.publishConfig.registry, 'https://registry.npmjs.org/');
    assert.equal(installedPackage.license, 'MIT');
    assert.deepEqual(readFileSync(join(installed, 'LICENSE')), readFileSync(resolve('LICENSE')));
    assert.deepEqual(readFileSync(join(installed, 'docs/core-quickstart.md')), readFileSync(resolve('docs/core-quickstart.md')));
    assert.equal(installedPackage.version, packageManifest.version);
    assert.match(installedPackage.version, /^\d+\.\d+\.\d+-alpha\.\d+$/u);
    assert.equal(installedPackage.dependencies, undefined);
    assert.equal(installedPackage.optionalDependencies, undefined);
    assert.deepEqual(Object.keys(installedPackage.bin).sort(), [
      'fundlix-pass',
      'fundlix-pass-mcp',
      'fundlix-pass-memory',
      'fundlix-pass-plugins'
    ]);
    const builder = join(consumer, 'node_modules', '.bin', 'fundlix-pass-plugins');
    const destination = join(consumer, 'plugins');
    const build = () => spawnSync(builder, [destination], { cwd: consumer, env, encoding: 'utf8' });
    const result = build();
    assert.equal(result.status, 0, result.stderr);
    assert.notEqual(build().status, 0, 'never replace an installed plugin directory');
    for (const host of ['codex', 'opencode']) {
      const plugin = join(destination, host);
      assert.equal(JSON.parse(readFileSync(join(plugin, 'package.json'))).version, packageManifest.version);
      for (const module of ['host', 'grants', 'vault', 'locale']) {
        const relative = 'private/' + module + '.mjs';
        assert.deepEqual(readFileSync(join(plugin, relative)), readFileSync(resolve('src', relative)));
      }
      const entry = join(plugin, host === 'codex' ? 'hook.mjs' : 'index.mjs');
      const load = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(process.argv[1])', entry], { cwd: consumer, env });
      assert.equal(load.status, 0, load.stderr.toString());
    }
    const cliBin = join(consumer, 'node_modules', '.bin', 'fundlix-pass');
    const mcpBin = join(consumer, 'node_modules', '.bin', 'fundlix-pass-mcp');
    const { dir, id } = vault(t, cliBin);
    const before = snapshot(dir);
    const viaCli = cli(dir, 'read', read(id), cliBin);
    const sdkScript = `
    import { openPass } from '@fundlix/pass';
    import { syntheticPassOptions } from '@fundlix/pass/synthetic';
    import { prepareConversationExtraction } from '@fundlix/pass/conversation-import';
    if(typeof prepareConversationExtraction !== 'function') throw new Error('missing public export');
    import { readFinancialDocumentState, previewFinancialDocument, prepareFinancialDocumentCreate } from '@fundlix/pass/financial-document';
    import { previewReference, searchReferences } from '@fundlix/pass/references';
    import { prepareTaskHandoff, verifyTaskHandoff, parseTaskHandoffCopy } from '@fundlix/pass/task-handoff';
    import { createHash } from 'node:crypto';
    const [directory,ownerId,memberId,recordId] = process.argv.slice(1);
    const pass = openPass(syntheticPassOptions(directory,ownerId));
    const scope = { mode:'synthetic', ownerId, members:[memberId] };
    const pages = [{lines:['fixture: cash contribution'],page:1}];
    const contentSha256 = createHash('sha256').update(JSON.stringify(pages)).digest('hex');
    const document = { schemaVersion:'fundlix-pass-fixture-document@1', mode:'synthetic',
      ownerId, sourceType:'investment-statement', asOf:'2026-01-31', pages, contentSha256 };
    const candidateId = 'fixture-candidate-contribution';
    const extraction = { schemaVersion:'fundlix-pass-financial-extraction@1', contentSha256, rows:[{
      candidateId, memberId, page:1, line:1, certainty:'stated', type:'contribution',
      value:{currency:'CNY',amountMinor:'100',occurredOn:'2026-01-01'}
    }] };
    const current = readFinancialDocumentState(pass,scope);
    const preview = previewFinancialDocument(scope,document,extraction,current);
    const prepared = prepareFinancialDocumentCreate(scope,document,extraction,current,{candidateId,previewSha256:preview.sha256});
    if (preview.rows[0].status !== 'review-required' || prepared.input.value.entryType !== 'principal')
      throw new Error('incorrect installed financial preview');
    const link = {kind:'reference',memberId,provenance:{source:'synthetic-fixture',asOf:'2026-01-31',evidenceSha256:null},
      value:{title:'fixture: sample article',url:'https://example.com/fixture-article',note:null,tags:['fixture-tag-agent']}};
    if (previewReference(pass,link).status !== 'new' ||
        searchReferences(pass,{members:[memberId],titleContains:null,tag:'fixture-tag-agent'}).length !== 0)
      throw new Error('incorrect installed reference preview');
    const value = pass.read({memberId,recordId,revision:null});
    const selection = {memberId, records:[{recordId,expectedSha256:value.sha256}], task:{
      reviewedAt:'2026-01-15T09:00:00Z', validUntil:'2026-01-16T09:00:00Z',
      goal:'fixture: review notes', artifacts:[], progress:'fixture: first example read',
      blocker:null,nextAction:'fixture: compare notes',evidenceLinks:[]
    }};
    const handoff=prepareTaskHandoff(pass,selection);
    const review={memberId,expectedSha256:handoff.sha256,asOf:'2026-01-15T12:00:00Z',
      handoff:parseTaskHandoffCopy(Buffer.from(JSON.stringify(handoff)))};
    const checked=verifyTaskHandoff(pass,review);
    process.stdout.write(JSON.stringify({value,selection,handoff,review,checked}));
  `;
    const sdk = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', sdkScript, dir, owner, member, id],
      { cwd: consumer, encoding: 'utf8', timeout: 10000 }
    );
    assert.equal(sdk.status, 0, sdk.stderr);
    const sdkResult=JSON.parse(sdk.stdout);
    assert.deepEqual(sdkResult.value, viaCli);
    assert.deepEqual(cli(dir, 'task-handoff', sdkResult.selection, cliBin),sdkResult.handoff);
    assert.deepEqual(cli(dir, 'verify-task-handoff', sdkResult.review, cliBin),sdkResult.checked);
    assert.equal(sdkResult.checked.status,'current');
    const badReview={...sdkResult.review,expectedSha256:'b'.repeat(64)};
    const badHandoff=spawnSync(cliBin,cliArgs(dir,'verify-task-handoff'),{
      cwd:consumer,input:JSON.stringify(badReview),encoding:'utf8',timeout:10000});
    assert.equal(badHandoff.status,1);
    assert.equal(badHandoff.stdout,'');
    assert.equal(JSON.parse(badHandoff.stderr).code,'PASS_HANDOFF_INTEGRITY');
    // Execute the actual installed bin, not the uninstalled source entry.
    const mcp = spawnSync(mcpBin, mcpArgs(dir, id), {
      cwd: consumer,
      input: lines(init(), initialized, call(2)),
      encoding: 'utf8',
      timeout: 10000
    });
    const [, tool] = parsed(mcp);
    assert.deepEqual(tool.result.structuredContent, viaCli);
    assert.deepEqual(JSON.parse(tool.result.content[0].text), viaCli);
    assert.deepEqual(snapshot(dir), before);
    const deny = spawnSync(mcpBin, mcpArgs(dir, id, owner, other), {
      cwd: consumer,
      input: lines(init(), initialized, call(2)),
      encoding: 'utf8',
      timeout: 10000
    });
    assert.equal(deny.status, 1);
    assert.equal(deny.stdout, '');
    assert.match(JSON.parse(deny.stderr).code, /^PASS_[A-Z_]+$/u);
    const actualCli = spawnSync(cliBin, cliArgs(dir, 'read'), {
      input: JSON.stringify(read(id)),
      cwd: consumer,
      encoding: 'utf8',
      timeout: 10000
    });
    assert.equal(actualCli.status, 0, actualCli.stderr);
    assert.deepEqual(JSON.parse(actualCli.stdout), viaCli);
    assert.deepEqual(snapshot(dir), before);
    retainVerifiedPackage(actual,tarball,packageManifest);
  }
);
