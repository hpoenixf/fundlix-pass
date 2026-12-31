import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from './index.mjs';
import { fixture } from './fixture.mjs';

function mount(grant) {
  let command, context;
  const previous = process.env.FUNDLIX_PASS_DSH;
  try {
    process.env.FUNDLIX_PASS_DSH = JSON.stringify(grant);
    apply({
      commands: { register: row => { command = row; } },
      systemPrompt: { context: row => { context = row; } }
    });
  } finally {
    if (previous === undefined) delete process.env.FUNDLIX_PASS_DSH;
    else process.env.FUNDLIX_PASS_DSH = previous;
  }
  assert.equal(context.interpolate, false);
  const session = {};
  return {
    run: rawInput => command.handler({ agent: { session }, rawInput }),
    brief: (target = session) => context.text({ session: target })
  };
}

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return fixture(root);
}

test('preview, select and clear are scoped and read only', t => {
  const { grant, pass, other } = setup(t);
  const before = pass.verify();
  const { run, brief } = mount(grant);
  assert.match(run('').text, /off/);
  assert.match(run(' preview').text, /paper kites/);
  assert.equal(run('select ' + other.recordId).kind, 'error');
  assert.equal(brief(), '');
  assert.equal(run(' select').kind, 'success');
  assert.match(brief(), /paper kites/);
  assert.doesNotMatch(brief(), /painted clouds/);
  assert.equal(brief({}), '');
  assert.equal(brief(null), '');
  assert.equal(mount(grant).brief(), '');
  run('clear');
  assert.equal(run('select').kind, 'error');
  assert.equal(brief(), '');
  assert.deepEqual(pass.verify(), before);
});

test('no fallback after a revision change', t => {
  const { grant, pass, memory } = setup(t);
  const { run, brief } = mount(grant);
  run('preview');
  run('select');
  assert.match(brief(), /paper kites/);
  pass.update({ operationId: 'update-pass', expectedGeneration: 2, recordId: grant.recordId,
    expectedSha256: grant.sha256, input: memory('fixture: new value') });
  assert.equal(brief(), '');
  assert.equal(run('preview').kind, 'error');
  assert.equal(run('select').kind, 'error');
});

test('missing, disabled, mismatched and foreign selections fail closed', t => {
  const { grant, other } = setup(t);
  for (const override of [{}, { synthetic: false }, { recordId: other.recordId },
    { memberId: 'fixture-member-foreign' }, { ownerId: 'fixture-owner-foreign' }]) {
    const { run, brief } = mount(Object.keys(override).length ? { ...grant, ...override } : {});
    assert.equal(run('select').kind, 'error');
    assert.equal(brief(), '');
    assert.doesNotMatch(run('preview').text, /paper kites|painted clouds|vault/);
  }
});

test('review is mandatory, session-local and cancelled on failed revalidation', t => {
  const { grant } = setup(t);
  const first = mount(grant);
  assert.equal(first.run('select').kind, 'error');
  assert.equal(first.run('preview').kind, 'success');
  assert.equal(mount(grant).run('select').kind, 'error');
  first.run('clear');
  assert.equal(first.run('select').kind, 'error');
  first.run('preview');
  assert.equal(first.run('select').kind, 'success');
  rmSync(grant.vault, { recursive: true });
  assert.equal(first.brief(), '');
  assert.equal(first.run('status').kind, 'error');
});

test('refuse ambiguous scope or incomplete operator grant', t => {
  const { grant } = setup(t);
  for (const invalid of [{ ...grant, extra: true }, { ...grant, sha256: null },
    { ...grant, vault: './vault' }, { ...grant, synthetic: 'true' }]) {
    assert.equal(mount(invalid).run('preview').kind, 'error');
  }
});
