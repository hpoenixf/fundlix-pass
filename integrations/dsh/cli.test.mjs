import { macPreview, supportedNode } from '../../src/private/platform.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));
const marker = 'fixture-must-not-be-echoed';
function cli(t, ...args) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'pass-help-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'memory-cli.mjs'), ...args],
    { env: { HOME: home, PATH: home }, encoding: 'utf8', input: marker, timeout: 15000 });
  assert.ifError(result.error);
  assert.deepEqual(readdirSync(home), []);
  assert.ok(![result.stdout, result.stderr].join('').includes(marker));
  return result;
}
test('help, version and doctor need neither a TTY nor an existing home profile', t => {
  for (const args of [[], ['--help'], ['help'], ['-h']]) {
    const run = cli(t, ...args);
    assert.equal(run.status, 0);
    assert.match(run.stdout, /doctor[\s\S]*init[\s\S]*add/);
    assert.match(run.stdout, /verify-backup/);
  }
  assert.equal(cli(t, '--version').stdout.trim(), pkg.version);
  const doctor = cli(t, 'doctor');
  assert.match(doctor.stdout, /Node.js 24\.24/);
  assert.match(doctor.stdout, /Pass.*optional/);
  if (macPreview) {
    assert.equal(doctor.status, 1);
    assert.match(doctor.stdout, /Local APFS[\s\S]*TTY unavailable[\s\S]*Swift toolchain/);
    assert.match(doctor.stdout, /@fundlix\/pass-plugins/);
    assert.doesNotMatch(doctor.stdout, / setup →/);
    const disabled = spawnSync(process.execPath, [join(import.meta.dirname, 'memory-cli.mjs'), 'doctor'],
      { env: { FUNDLIX_PASS_MACOS_PREVIEW: '0' }, encoding: 'utf8' });
    assert.equal(disabled.status, 1);
    assert.match(disabled.stdout, /optional.*disabled/);
  } else if (process.platform === 'darwin') {
    assert.equal(doctor.status, 1);
    assert.match(doctor.stdout, /Apple Silicon/);
  } else if (process.platform !== 'linux') {
    assert.equal(doctor.status, 1);
    assert.match(doctor.stdout, /仅支持 Linux/);
  }
});
test('private input refuses pipes and rejects invalid arguments without copying them to errors', t => {
  for (const [args, message] of [
    [['init'], /交互终端/], [['add', marker], /参数/], [[marker], /参数/],
    [['share', 'a'.repeat(32), marker], /请求码/], [['revoke', marker], /请求码/],
    [['remove', marker], /记录 ID/], [['verify-backup', marker], /交互终端/]
  ]) {
    const run = cli(t, ...args);
    assert.equal(run.status, 1);
    assert.match(run.stderr, message);
  }
});

test('explicit language overrides inherited locale', () => {
  for (const [lang, expected] of [['en', /Linux local encrypted memory/], ['zh', /本机加密记忆/]]) {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'memory-cli.mjs'), '--help'],
      { env: { LANG: 'en_US.UTF-8', FUNDLIX_PASS_LANG: lang }, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, macPreview ? (lang === 'en' ? /macOS vault preview/ : /macOS 本机库预览/) : expected);
  }
});

test('private plugins support the qualified Node lines only', () => {
  assert.equal(pkg.engines.node, '>=24.24.0 <25 || >=26.11.1 <27');
  for (const version of ['24.24.0', '24.25.1', '26.11.1', '26.12.0']) assert.ok(supportedNode(version));
  for (const version of ['22.21.0', '24.23.9', '25.9.0', '26.11.0', '26.11.1-rc.1', '27.0.0']) {
    assert.equal(supportedNode(version), false);
  }
});
