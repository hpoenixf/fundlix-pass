import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import {
  workspace,
  owner,
  member,
  other,
  memory,
  ledger,
  policy,
  newRequest,
  memberList,
  read,
  select
} from './fixtures.mjs';

const cliPath = resolve('src/cli.mjs');
function args(dir, cmd, subject = owner) {
  return ['--synthetic', '--vault', dir, '--owner', subject, cmd];
}
function call(dir, cmd, input, cli = cliPath, subject = owner) {
  const result = spawnSync(process.execPath, [cli, ...args(dir, cmd, subject)], {
    input: input === undefined ? undefined : JSON.stringify(input),
    encoding: 'utf8',
    timeout: 10000
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
function ok(dir, cmd, input, cli = cliPath) {
  const r = call(dir, cmd, input, cli);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}
function coldConsumer(t) {
  const root = workspace(t),
    dir = join(root, 'consumer');
  mkdirSync(dir);
  cpSync(resolve('src'), join(dir, 'src'), { recursive: true });
  cpSync(resolve('package.json'), join(dir, 'package.json'));
  assert.equal(existsSync(join(dir, 'node_modules')), false);
  const packageJson = JSON.parse(readFileSync(join(dir, 'package.json')));
  assert.equal(packageJson.dependencies, undefined);
  assert.equal(packageJson.optionalDependencies, undefined);
  const cli = join(dir, 'src', 'cli.mjs');
  return { root, cli };
}

test('clean offline consumer exercises all CLI operations across process boundaries', (t) => {
  const { root, cli } = coldConsumer(t);
  const source = join(root, 'source'),
    dest = join(root, 'dest');
  assert.equal(ok(source, 'init', { members: [member, other] }, cli).generation, 0);
  ok(dest, 'init', { members: [member, other] }, cli);
  const records = [memory(), ledger, policy];
  const receipts = records.map((spec, i) =>
    ok(source, 'create', newRequest(i, 'created-' + i, spec), cli)
  );
  const ids = receipts.map((r) => r.changes[0].recordId);
  const first = ok(source, 'read', read(ids[0]), cli);
  assert.equal(first.value.text, records[0].value.text);
  const updated = ok(
    source,
    'update',
    {
      operationId: 'update',
      expectedGeneration: 3,
      recordId: ids[0],
      expectedSha256: first.sha256,
      input: memory('fixture: different tea')
    },
    cli
  );
  const deleted = ok(
    source,
    'delete',
    {
      operationId: 'delete',
      expectedGeneration: 4,
      recordId: ids[0],
      memberId: member,
      expectedSha256: updated.changes[0].sha256
    },
    cli
  );
  assert.deepEqual(ok(source, 'receipt', { operationId: 'delete' }, cli), deleted);
  assert.equal(ok(source, 'list', memberList([member, other]), cli).length, 2);
  assert.equal(ok(source, 'read', read(ids[0]), cli).value, null);
  const bundle = ok(source, 'export', select(ids, [member, other]), cli);
  const preview = ok(dest, 'preview-import', bundle, cli);
  assert.equal(ok(dest, 'verify', undefined, cli).generation, 0);
  const request = {
    operationId: 'sync',
    expectedGeneration: preview.expectedGeneration,
    previewSha256: preview.sha256,
    bundle
  };
  const committed = ok(dest, 'commit-import', request, cli);
  assert.equal(committed.changes.length, 5);
  assert.deepEqual(ok(dest, 'commit-import', request, cli), committed);
  assert.deepEqual(ok(dest, 'export', select(ids, [member, other]), cli), bundle);
  assert.equal(ok(dest, 'verify', undefined, cli).deleted, 1);
  const denied = call(source, 'read', read(ids[0]), cli, 'fixture-owner-foreign');
  assert.equal(denied.status, 1);
  assert.equal(denied.stdout, '');
  assert.equal(JSON.parse(denied.stderr).code, 'PASS_SCOPE_DENIED');
  assert.doesNotMatch(denied.stderr, /fixture-owner-foreign|consumer|dewdrop|tea/iu);
  const invalid = call(
    source,
    'create',
    newRequest(5, 'bad', memory('fixture: password example')),
    cli
  );
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.doesNotMatch(invalid.stderr, /password example|fixture:/iu);
  assert.equal(ok(source, 'verify', undefined, cli).generation, 5);
  const untouched = join(root, 'not-created');
  const bad = spawnSync(
    process.execPath,
    [cli, '--real', '--vault', untouched, '--owner', owner, 'init'],
    { input: JSON.stringify({ members: [member] }), encoding: 'utf8' }
  );
  assert.equal(bad.status, 2);
  assert.equal(existsSync(untouched), false);
});

function concurrent(dir, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args(dir, 'create')], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (v) => (stdout += v));
    child.stderr.on('data', (v) => (stderr += v));
    child.once('error', reject);
    child.once('exit', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify(input));
  });
}

test('two concurrent real process writers cannot overwrite a generation; identical operations return one receipt', async (t) => {
  const root = workspace(t),
    dir = join(root, 'race');
  ok(dir, 'init', { members: [member] });
  const [a, b] = await Promise.all([
    concurrent(dir, newRequest(0, 'writer-a', memory())),
    concurrent(dir, newRequest(0, 'writer-b', memory('fixture: second choice')))
  ]);
  assert.deepEqual([a.status, b.status].sort(), [0, 1]);
  assert.equal(
    JSON.parse([a, b].find((r) => r.status === 1).stderr).code,
    'PASS_GENERATION_CONFLICT'
  );
  assert.equal(ok(dir, 'verify').generation, 1);
  const repeat = newRequest(1, 'same-operation', ledger);
  const [one, two] = await Promise.all([concurrent(dir, repeat), concurrent(dir, repeat)]);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(two.status, 0, two.stderr);
  assert.deepEqual(JSON.parse(one.stdout), JSON.parse(two.stdout));
  assert.equal(ok(dir, 'verify').generation, 2);
  assert.equal(ok(dir, 'verify').active, 2);
});

// Interrupt the actual production file-publish primitive in a disposable
// subprocess, before and directly after the atomic link. No production test
// injection API or fake committed receipt is introduced.
function interrupted(dir, request, after) {
  const script = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const original=fs.linkSync;
    fs.linkSync=(...args)=>{
      if(String(args[1]).endsWith('generation-000001.sealed')){
        if(${after}) original(...args);
        process.exit(73);
      }
      return original(...args);
    };
    syncBuiltinESMExports();
    const {openPass}=await import(${JSON.stringify(new URL('../src/service/pass.mjs', import.meta.url).href)});
    const {publicFixtureKeyProvider}=await import(${JSON.stringify(new URL('../src/security/sealed.mjs', import.meta.url).href)});
    let body='';
    for await (const part of process.stdin) body+=part;
    const pass=openPass({directory:${JSON.stringify(dir)},ownerId:${JSON.stringify(owner)},
      mode:'synthetic',keyId:'fixture-key-cli',keyProvider:publicFixtureKeyProvider});
    pass.create(JSON.parse(body));
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    input: JSON.stringify(request),
    encoding: 'utf8',
    timeout: 10000
  });
}

test('process interruption before publish leaves old generation; after link cold-reopen finds exact committed receipt', (t) => {
  const root = workspace(t);
  const before = join(root, 'before'),
    after = join(root, 'after');
  for (const d of [before, after]) ok(d, 'init', { members: [member] });
  const request = newRequest(0, 'interrupted', memory());
  const first = interrupted(before, request, false);
  assert.equal(first.status, 73, first.stderr);
  assert.equal(ok(before, 'verify').generation, 0);
  assert.equal(ok(before, 'receipt', { operationId: request.operationId }), null);
  assert.ok(readdirSync(before).some((name) => name.startsWith('pending-')));
  assert.equal(ok(before, 'verify').versions, 0);
  const second = interrupted(after, request, true);
  assert.equal(second.status, 73, second.stderr);
  assert.ok(readdirSync(after).some((name) => name.startsWith('pending-')));
  assert.equal(ok(after, 'verify').generation, 1);
  const original = ok(after, 'receipt', { operationId: request.operationId });
  assert.equal(original.generation, 1);
  assert.deepEqual(ok(after, 'create', request), original);
  assert.equal(ok(after, 'verify').generation, 1);
  assert.equal(ok(after, 'verify').versions, 1);
});

function failDirectorySync(dir, cmd, request, hit) {
  const script = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const original=fs.fsyncSync;
    let calls=0;
    fs.fsyncSync=(fd)=>{
      if(fs.fstatSync(fd).isDirectory() && ++calls===${hit})
        throw Object.assign(Error('synthetic storage sync fault'),{code:'EIO'});
      return original(fd);
    };
    syncBuiltinESMExports();
    process.argv=[process.execPath,${JSON.stringify(cliPath)},...${JSON.stringify(args(dir, cmd))}];
    await import(${JSON.stringify(new URL('../src/cli.mjs', import.meta.url).href)});
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    input: JSON.stringify(request),
    encoding: 'utf8',
    timeout: 10000
  });
}

test('visible generation is not a durable success until directory sync; unknown reports no receipt', (t) => {
  const root = workspace(t),
    dir = join(root, 'sync-fault');
  ok(dir, 'init', { members: [member] });
  const input = newRequest(0, 'sync-unknown', memory());
  // First directory sync qualifies the starting generation, second is after link.
  const failed = failDirectorySync(dir, 'create', input, 2);
  assert.equal(failed.status, 3, failed.stderr);
  assert.equal(failed.stdout, '');
  assert.deepEqual(JSON.parse(failed.stderr), {
    schemaVersion: 'fundlix-pass-error@1',
    code: 'PASS_OUTCOME_UNKNOWN'
  });
  assert.equal(ok(dir, 'verify').generation, 1);
  // A second observer must not claim a durable receipt while its own sync fails.
  const readFailure = failDirectorySync(dir, 'receipt', { operationId: input.operationId }, 1);
  assert.equal(readFailure.status, 3);
  assert.equal(readFailure.stdout, '');
  assert.equal(JSON.parse(readFailure.stderr).code, 'PASS_OUTCOME_UNKNOWN');
  // Read the already committed operation, rather than replay the write.
  const recovered = ok(dir, 'receipt', { operationId: input.operationId });
  assert.equal(recovered.operationId, input.operationId);
  assert.equal(recovered.generation, 1);
  assert.equal(ok(dir, 'verify').versions, 1);
});
