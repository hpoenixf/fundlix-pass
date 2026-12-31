// Operator-owned, non-confidential preferences. Never part of the Pass fixture vault.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync,
  readSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

function check(ok) {
  if (!ok) throw Error('Note unavailable');
}

function location(alias, create = false) {
  check(process.platform === 'linux' && typeof alias === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(alias));
  const home = homedir();
  check(isAbsolute(home) && realpathSync(home) === home);
  const dir = join(home, '.fundlix-dsh-notes');
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  check(st.isDirectory() && st.uid === process.getuid() && (st.mode & 0o777) === 0o700);
  return join(dir, alias + '.txt');
}

function parse(bytes) {
  check(bytes.length <= 2048);
  const text = new TextDecoder('utf8', { fatal: true }).decode(bytes).trim();
  check(text && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text));
  return text;
}

export function readNote(alias) {
  const file = location(alias);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd, { bigint: true });
    check(st.isFile() && st.size <= 2048n && st.nlink === 1n &&
      st.uid === BigInt(process.getuid()) && (st.mode & 0o777n) === 0o600n);
    const buf = Buffer.alloc(Number(st.size));
    check(readSync(fd, buf) === buf.length);
    const after = lstatSync(file, { bigint: true });
    check(after.ino === st.ino && after.dev === st.dev && after.ctimeNs === st.ctimeNs);
    const text = parse(buf);
    const revision = createHash('sha256').update([st.dev, st.ino, st.ctimeNs].join(':')).update(buf).digest('hex');
    return { text, revision };
  } finally { closeSync(fd); }
}

export function saveNote(alias, bytes, replace = false) {
  const text = parse(bytes);
  const file = location(alias, true);
  if (!replace) {
    writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
    return;
  }
  const original = readNote(alias);
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
  try {
    check(readNote(alias).revision === original.revision);
    renameSync(temp, file);
  } catch (err) {
    unlinkSync(temp);
    throw err;
  }
}

export function removeNote(alias) {
  readNote(alias);
  unlinkSync(location(alias));
}
