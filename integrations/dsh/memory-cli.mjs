#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { check, commit, decode, encode, grantFor, readBytes, token, transaction,
  validateText, backupNew } from './vault.mjs';
import { approve, lock, revoke } from './private-session.mjs';

const [action, id, code] = process.argv.slice(2);
const usage = 'fundlix-dsh-memory doctor | verify-backup FILE | init | list | search | add | show ID | replace ID | remove ID | rotate | backup FILE | restore FILE | share ID CODE | revoke CODE | lock';
function ask(label, visible = false) {
  check(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
  const result = spawnSync('/usr/bin/systemd-ask-password',
    ['--timeout=120', '--emoji=no', '-n', '--echo=' + (visible ? 'yes' : 'no'), label],
    { stdio: ['inherit', 'pipe', 'inherit'], timeout: 125000, maxBuffer: 16384 });
  check(result.status === 0 && result.stdout.length);
  return result.stdout;
}
function password(label, confirm, fn) {
  const pass = ask(label + ' (至少 16 字节):');
  try {
    check(pass.length >= 16 && pass.length <= 1024);
    if (confirm) {
      const again = ask('重复新口令:');
      try { check(pass.equals(again)); } finally { again.fill(0); }
    }
    return fn(pass);
  } finally { pass.fill(0); }
}
function seal(records, pass) {
  const bytes = encode(records, pass);
  const copy = decode(bytes, pass).records;
  check(copy.size === records.size && [...records].every(([k, v]) => copy.get(k) === v));
  return bytes;
}
function confirm(word) {
  check(ask('输入 ' + word + ' 确认:', true).toString() === word);
}
// Non-interactive. Never open a vault, list keys or emit command output.
function doctor() {
  const probe = (bin, args) => spawnSync(bin, args, { stdio: 'ignore', timeout: 3000 }).status === 0;
  const [major, minor] = process.versions.node.split('.').map(Number);
  const checks = [
    ['Linux', process.platform === 'linux'],
    ['Node.js 24.24+', major === 24 && minor >= 24],
    ['flock', probe('/usr/bin/flock', ['--version'])],
    ['systemd-ask-password', probe('/usr/bin/systemd-ask-password', ['--emoji=no', '--version'])]
  ];
  for (const [name, ok] of checks) console.log(name, ok ? 'OK' : 'unavailable');
  console.log('DSH session keyring (optional)', probe('keyctl', ['show', '@s']) ? 'visible' : 'unavailable');
  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
}
function verifyBackup() {
  const bytes = readBytes(id);
  password('备份口令', false, pass => {
    const { records } = decode(bytes, pass);
    console.log('备份可解密，记录数 ' + records.size);
  });
}
function manage() {
  if (action === 'lock') { lock(); return; }
  if (action === 'revoke') { check(revoke(id)); return; }
  if (action === 'init' || action === 'restore') {
    const create = (records, previous) => password('新库口令', true, pass => {
      if (previous) check(!pass.equals(previous));
      commit(seal(records, pass), true);
    });
    if (action === 'init') create(new Map());
    else password('备份口令', false, pass => create(decode(readBytes(id), pass).records, pass));
    return;
  }
  const bytes = readBytes();
  password('私人库口令', false, pass => {
    const { records, keys } = decode(bytes, pass);
    if (action === 'list' || action === 'search') {
      const query = action === 'search' ? ask('输入关键词（不回显）:').toString().toLowerCase() : '';
      for (const [key, value] of records) {
        if (value.toLowerCase().includes(query)) console.log(key, Array.from(value.split('\n')[0]).slice(0, 32).join(''));
      }
      return;
    }
    if (action === 'backup' || action === 'rotate') {
      const backup = action === 'backup';
      password(backup ? '独立备份口令' : '新库口令', true, next => {
        check(!next.equals(pass));
        const copy = seal(records, next);
        if (backup) {
          backupNew(id, copy);
        } else commit(copy, false);
      });
      return;
    }
    const key = action === 'add' ? token() : id;
    if (action !== 'add') check(records.has(key));
    if (action === 'show') { console.log(records.get(key)); return; }
    if (action === 'share') {
      console.log('即将授权 DSH 将以下原文发往模型。日志和历史副本无法撤回。');
      console.log(JSON.stringify(records.get(key)));
      console.log('仅在核对当前会话的请求码后继续:', code);
      confirm('SHARE');
      approve(code, grantFor(bytes, keys, key));
      return;
    }
    if (action === 'remove') {
      confirm('REMOVE');
      records.delete(key);
    } else {
      check(action === 'add' || action === 'replace');
      const input = ask('输入一条私人记忆（单行，不回显）:');
      try { records.set(key, validateText(new TextDecoder('utf8', { fatal: true }).decode(input))); }
      finally { input.fill(0); }
    }
    commit(seal(records, pass), false);
    console.log(key);
  });
}
try {
  if (!action || action === 'help') console.log(usage);
  else if (action === 'doctor' && process.argv.length === 3) doctor();
  else {
    const nargs = { init: 0, list: 0, search: 0, add: 0, show: 1, replace: 1, remove: 1, rotate: 0,
      'verify-backup': 1, backup: 1, restore: 1, share: 2, revoke: 1, lock: 0 };
    check(Object.hasOwn(nargs, action) && process.argv.length === 3 + nargs[action]);
    check(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
    if (['show', 'replace', 'remove', 'share', 'revoke'].includes(action)) check(/^[a-f0-9]{32}$/.test(id));
    if (action === 'share') check(/^[a-f0-9]{32}$/.test(code));
    if (action === 'verify-backup') verifyBackup();
    else if (action === 'lock' || action === 'revoke') manage();
    else transaction(manage);
    console.error('OK');
  }
} catch {
  console.error('未能确认完成。检查终端、口令、权限、请求码和文件状态。写入失败后先核对库内容。');
  process.exitCode = 1;
}
