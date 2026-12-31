import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, linkSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readNote, removeNote, saveNote } from './notes.mjs';
import { registerLocal } from './local.mjs';
import { apply } from './index.mjs';

const preference = Buffer.from('请用简体中文，先给结论，再列验证步骤。');
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'pref-'));
  const prev = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    process.env.HOME = prev;
    rmSync(home, { recursive: true, force: true });
  });
  let time = 0, command, context;
  const session = {};
  registerLocal({
    commands: { register: row => { command = row; } },
    systemPrompt: { context: row => { context = row; } }
  }, 'work', () => time);
  return {
    file: join(home, '.fundlix-dsh-notes/work.txt'),
    advance: ms => { time += ms; },
    run: (rawInput, target = session) => command.handler({ agent: { session: target }, rawInput }),
    brief: (target = session) => context.text({ session: target })
  };
}

test('real preference is opt-in, session isolated and expires from preview', t => {
  const { run, brief, advance } = setup(t);
  saveNote('work', preference);
  saveNote('private', Buffer.from('unselected'));
  assert.equal(run('select').kind, 'error');
  assert.equal(run('preview private').kind, 'error');
  assert.match(run('preview').text, /简体中文/);
  assert.equal(brief(), '');
  assert.equal(run('select', {}).kind, 'error');
  advance(600000);
  run('select');
  assert.match(brief(), /简体中文/);
  assert.doesNotMatch(brief(), /unselected/);
  assert.equal(brief({}), '');
  advance(1200000);
  assert.equal(brief(), '');
  assert.equal(run('select').kind, 'error');
});

test('replacement including same text, clear and deletion revoke a live grant', t => {
  const { run, brief } = setup(t);
  saveNote('work', preference);
  assert.throws(() => saveNote('work', preference));
  for (const change of [() => saveNote('work', preference, true), () => run('clear'), () => removeNote('work')]) {
    run('preview');
    assert.equal(run('select').kind, 'success');
    assert.match(brief(), /简体中文/);
    change();
    assert.equal(brief(), '');
    assert.equal(run('select').kind, 'error');
  }
  assert.equal(run('preview').kind, 'error');
});

test('invalid names, invalid UTF-8, controls, oversized input and unsafe files fail closed', t => {
  const { file } = setup(t);
  for (const alias of ['../x', '/tmp/test', '', 'a'.repeat(33)]) assert.throws(() => saveNote(alias, preference));
  for (const value of [Buffer.from([255]), Buffer.alloc(2049), Buffer.from('a\nb'), Buffer.from('  ')])
    assert.throws(() => saveNote('work', value));
  saveNote('work', preference);
  chmodSync(file, 0o644);
  assert.throws(() => readNote('work'));
  chmodSync(file, 0o600);
  symlinkSync(file, file.replace('work.txt', 'alias.txt'));
  assert.throws(() => readNote('alias'));
  linkSync(file, file + '.link');
  assert.throws(() => readNote('work'));
});

test('local and synthetic sources cannot be combined', t => {
  setup(t);
  const old = { ...process.env };
  try {
    process.env.FUNDLIX_PASS_NOTE = 'work';
    process.env.FUNDLIX_PASS_DSH = '{}';
    assert.throws(() => apply({}), /one Pass mode/);
  } finally {
    for (const key of ['FUNDLIX_PASS_DSH', 'FUNDLIX_PASS_NOTE']) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
});
