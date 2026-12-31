#!/usr/bin/env node
import { linuxLocal, localPlatform, macLocal, macTools, probe, terminalInput } from './platform.mjs';
import { lstatSync, readFileSync } from 'node:fs';
import { check, commit, decode, encode, ensureNewVault, grantFor, Guidance, readBytes, token,
  transaction, validateText, backupNew } from './vault.mjs';
import { approve, keyctl, lock, revoke } from './private-session.mjs';

const [action, id, code] = process.argv.slice(2);
const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version;
const usage = [
  'fundlix-dsh-memory ' + version + ' · 本机加密记忆',
  '首次使用   doctor → init → add → list → backup FILE → verify-backup FILE',
  '查阅编辑   search | show ID | replace ID | remove ID',
  '口令恢复   rotate | restore FILE（只恢复到空环境）',
  'DSH 分享   share ID CODE | revoke CODE | lock（仅 Linux 当前内核会话）',
  '已有库请跳过 init。口令和正文只在交互终端输入，不要写在命令中。',
  '示例   fundlix-dsh-memory doctor'
].join('\n');
const terminal = '请在本机交互终端直接运行，勿使用管道、重定向或聊天输入口令。';
const ringHelp = '请检查 keyutils 和 Linux 会话密钥环，确保与 DSH 在同一授权终端中运行。';

function ask(label, visible = false) {
  const result = terminalInput(label, visible);
  check(result.status === 0 && result.stdout.length,
    '输入为空、超时或已取消。若没有出现提示，请运行 fundlix-dsh-memory doctor。');
  return result.stdout;
}
function password(label, confirm, fn) {
  const pass = ask(label + ' (至少 16 字节):');
  try {
    check(pass.length >= 16 && pass.length <= 1024, '口令长度须为 16 至 1024 字节。');
    if (confirm) {
      const again = ask('重复新口令:');
      try { check(pass.equals(again), '两次输入的口令不一致，未写入。'); } finally { again.fill(0); }
    }
    return fn(pass);
  } finally { pass.fill(0); }
}
function unlock(bytes, pass) {
  try { return decode(bytes, pass); }
  catch { throw new Guidance('无法解密。请核对相应口令和文件完整性，保留原件。'); }
}
function seal(records, pass) {
  const bytes = encode(records, pass);
  const copy = decode(bytes, pass).records;
  check(copy.size === records.size && [...records].every(([k, v]) => copy.get(k) === v));
  return bytes;
}
function confirm(word) {
  check(ask('输入 ' + word + ' 确认:', true).toString() === word, '已取消，未执行该操作。');
}
// No vault access, TTY prompt, key enumeration or forwarding of probe output.
function doctor() {
  const linux = linuxLocal;
  const [major, minor] = process.versions.node.split('.').map(Number);
  const checks = [
    ['Local storage (Linux / macOS ARM64)', localPlatform, '仅支持 Linux 或 Apple Silicon macOS 本地文件系统。'],
    ['Node.js 24.24+ (<25)', major === 24 && minor >= 24, '请切换到已验证的 Node.js 24.24.0。'],
    ...(macLocal ? [['macOS native file lock & TTY', macTools(), '需要可用的系统 Python 3（fcntl、getpass、termios）。']] : [
    ['flock', linux && probe('/usr/bin/flock', ['--version']), '请安装 util-linux。'],
    ['systemd-ask-password', linux && probe('/usr/bin/systemd-ask-password',
      ['--timeout=120', '--emoji=no', '-n', '--echo=no', '--version']), '请检查 systemd 口令工具及选项支持。']])
  ];
  console.log('fundlix-dsh-memory ' + version + ' · ' + process.platform + ' · Node ' + process.version);
  for (const [name, ok, hint] of checks) console.log(name, ok ? 'OK' : 'unavailable · ' + hint);
  const visible = linux && probe(keyctl, ['describe', '@s']);
  console.log('DSH session keyring (optional)', visible ? 'visible · 尚未验证写入权限。' : 'unavailable · 单独使用加密库无需密钥环。');
  if (linux && !visible) console.log(ringHelp);
  if (macLocal) console.log('macOS 仅支持独立本机库，DSH 会话分享暂不支持。');
  if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
  else console.log('本机工具齐备。首次运行 fundlix-dsh-memory init，已有库请用 fundlix-dsh-memory list。');
}
function read(backup = false) {
  try { return readBytes(backup ? id : undefined); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
    throw new Guidance(backup ? '找不到备份文件。请核对文件位置。' :
      '未找到私人库。首次使用请运行 fundlix-dsh-memory init，已有库请先核对当前系统账号和主目录。');
  }
}
function withBackup(fn) {
  const bytes = read(true);
  password('备份口令', false, pass => fn(unlock(bytes, pass).records, pass));
}
function create(records, previous) {
  password('新库口令', true, pass => {
    check(!previous || !pass.equals(previous), '库口令须与备份口令不同。');
    commit(seal(records, pass), true);
  });
  console.error(previous ? '已恢复，请用 list 和 show ID 核对记录。' :
    '私人库已创建。运行 fundlix-dsh-memory add，先试一条可重新创建的低敏文字。');
}
function manage() {
  if (action === 'init' || action === 'restore') {
    ensureNewVault();
    if (action === 'restore') return withBackup(create);
    console.error('请单独保管新口令。遗失口令且没有可用备份时无法恢复。输入不会回显。');
    return create(new Map());
  }
  if (action === 'backup') check(!lstatSync(id, { throwIfNoEntry: false }), '备份目标已存在，请换用新文件名。');
  const bytes = read();
  password('私人库口令', false, pass => {
    const { records, keys } = unlock(bytes, pass);
    if (action === 'list' || action === 'search') {
      const query = action === 'search' ? ask('输入关键词（不回显）:').toString().toLowerCase() : '';
      let found = false;
      for (const [key, value] of records) {
        if (!value.toLowerCase().includes(query)) continue;
        console.log(key, Array.from(value.split('\n')[0]).slice(0, 32).join(''));
        found = true;
      }
      if (!found) console.error(records.size ? '未找到匹配记录。' : '库中还没有记录。运行 fundlix-dsh-memory add 添加一条。');
      return;
    }
    if (action === 'backup' || action === 'rotate') {
      const backup = action === 'backup';
      password(backup ? '独立备份口令' : '新库口令', true, next => {
        check(!next.equals(pass), '请使用不同于当前库口令的新口令。');
        const copy = seal(records, next);
        if (backup) {
          backupNew(id, copy);
          console.error('已写入备份。请用 fundlix-dsh-memory verify-backup FILE 核对，另存备份口令。');
        } else {
          commit(copy, false);
          console.error('已更换库口令。旧备份仍使用各自的备份口令。');
        }
      });
      return;
    }
    const key = action === 'add' ? token() : id;
    if (action !== 'add') check(records.has(key), '未找到该记录。请用 list 核对记录 ID。');
    if (action === 'show') { console.log(records.get(key)); return; }
    if (action === 'share') {
      console.log('即将授权 DSH 将以下原文发往模型。日志和历史副本无法撤回。');
      console.log(JSON.stringify(records.get(key)));
      console.log('仅在核对当前会话的请求码后继续:', code);
      confirm('SHARE');
      approve(code, grantFor(bytes, keys, key));
      console.error('已批准。请在 5 分钟内回到原会话执行 /pass select。');
      return;
    }
    if (action === 'remove') {
      confirm('REMOVE');
      records.delete(key);
    } else {
      check(action === 'add' || action === 'replace');
      check(action !== 'add' || records.size < 128, '私人库已达 128 条。请先备份，再整理已有记录。');
      const input = ask('输入一条私人记忆（单行，不回显）:');
      try { records.set(key, validateText(new TextDecoder('utf8', { fatal: true }).decode(input))); }
      catch { throw new Guidance('请输入单行有效文字，最多 8192 字节，不能只含空白或包含控制字符。'); }
      finally { input.fill(0); }
    }
    commit(seal(records, pass), false);
    console.log(key);
    if (action === 'add' && records.size === 1) console.error('请用 list 核对首条记录，并用 backup FILE 创建独立加密备份。');
  });
}

function main() {
  if (!action || ['help', '--help', '-h'].includes(action)) return console.log(usage);
  if (process.argv.length === 3 && ['--version', '-v'].includes(action)) return console.log(version);
  if (action === 'doctor' && process.argv.length === 3) return doctor();
  const nargs = { init: 0, list: 0, search: 0, add: 0, show: 1, replace: 1, remove: 1, rotate: 0,
    'verify-backup': 1, backup: 1, restore: 1, share: 2, revoke: 1, lock: 0 };
  check(Object.hasOwn(nargs, action) && process.argv.length === 3 + nargs[action],
    '命令或参数有误。运行 fundlix-dsh-memory --help 查看用法。');
  const valid = value => /^[a-f0-9]{32}$/.test(value);
  if (['show', 'replace', 'remove', 'share'].includes(action)) check(valid(id), '记录 ID 须为 list 显示的 32 位小写十六进制值。');
  if (action === 'share' || action === 'revoke') check(valid(action === 'share' ? code : id), '请核对 /pass request 给出的完整请求码。');
  check(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY, terminal);
  check(localPlatform && (!macLocal || macTools()), '本机存储平台或工具不支持。请运行 fundlix-dsh-memory doctor。');
  if (['share','revoke','lock'].includes(action)) check(linuxLocal, 'DSH 会话分享仅支持 Linux；macOS 本机库不会分享。');
  if (action === 'verify-backup') withBackup(records => console.log('备份可解密，记录数 ' + records.size));
  else if (action === 'lock') lock();
  else if (action === 'revoke') check(revoke(id), '未找到可撤销的请求或授权，可能已过期。' + ringHelp);
  else transaction(manage);
  console.error('OK');
}
try { main(); }
catch (err) {
  if (err instanceof Guidance) console.error(err.message);
  else if (['lock', 'revoke', 'share'].includes(action)) console.error('无法确认授权或撤销。请核对请求码及时限。' + ringHelp);
  else if (err.code === 'EEXIST') console.error('目标已存在，未覆盖。请检查现有文件。');
  else if (['EACCES', 'EPERM', 'ELOOP'].includes(err.code)) console.error('访问受限。请核对文件所有者、权限和符号链接。');
  else console.error('未能确认完成。请检查目录、磁盘空间和文件系统。写入失败后先核对库或备份。');
  process.exitCode = 1;
}
