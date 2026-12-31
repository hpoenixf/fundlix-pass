// Local single-owner vault. DSH receives one record key, never the index key.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { constants as C, closeSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { acquireLocalLock, checkedLocalFD, linuxLocal, localPlatform, macLocal } from './platform.mjs';

// Only fixed operator guidance is safe to print. Never surface OS or crypto error text.
export class Guidance extends Error {}
export function check(ok, message) {
  if (!ok && message) throw new Guidance(message);
  if (!ok) throw Error('Private memory unavailable');
}
const MAX = 2 * 1024 * 1024;
const idOK = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export const token = () => randomBytes(16).toString('hex');
const digest = b => createHash('sha256').update(b).digest('hex');
const format = 'fundlix-private-v1';

export function validateText(text) {
  check(typeof text === 'string' && text.trim() && text.isWellFormed() &&
    !/[\p{Cc}\p{Cf}]/u.test(text.replaceAll('\n', '')) && Buffer.byteLength(text) <= 8192);
  return text;
}

function derive(password, salt) {
  check(Buffer.isBuffer(password) && password.length >= 16 && password.length <= 1024 && idOK(salt));
  return scryptSync(password, Buffer.from(salt, 'hex'), 32,
    { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}

function seal(key, data, purpose) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(format + ':' + purpose));
  return Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
function open(key, encoded, purpose) {
  const bytes = Buffer.from(encoded, 'base64');
  check(bytes.length >= 28 && bytes.toString('base64') === encoded);
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 });
  cipher.setAAD(Buffer.from(format + ':' + purpose));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
}

export function encode(records, password) {
  check(records instanceof Map && records.size <= 128);
  const salt = token(), keys = {}, items = {};
  for (const [id, text] of records) {
    check(idOK(id));
    const key = randomBytes(32);
    try {
      items[id] = seal(key, validateText(text), id);
      keys[id] = key.toString('base64');
    } finally { key.fill(0); }
  }
  const root = derive(password, salt);
  try {
    const index = seal(root, JSON.stringify({ keys, manifest: digest(JSON.stringify(items)) }), 'index');
    const bytes = Buffer.from(JSON.stringify({ format, salt, index, items }));
    check(bytes.length <= MAX);
    return bytes;
  } finally { root.fill(0); }
}

export function decode(bytes, password) {
  const data = JSON.parse(bytes);
  check(data.format === format && bytes.equals(Buffer.from(JSON.stringify(data))));
  const root = derive(password, data.salt);
  try {
    const { keys, manifest } = JSON.parse(open(root, data.index, 'index'));
    check(manifest === digest(JSON.stringify(data.items)));
    const records = new Map();
    for (const [id, encoded] of Object.entries(keys)) {
      check(idOK(id));
      const key = Buffer.from(encoded, 'base64');
      try { records.set(id, validateText(open(key, data.items[id], id))); }
      finally { key.fill(0); }
    }
    return { records, keys };
  } finally { root.fill(0); }
}

const sameObject = (a, b) => a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode;
// New Mac storage is restricted to a canonical, owner-controlled parent on
// local APFS, without extended ACLs or group/other write permission. Open the
// directory itself, verify identity, and inspect ACL/volume on that descriptor.
function macDirectory(path, privateOnly = false) {
  if (!macLocal) return;
  const dir = resolve(path);
  check(realpathSync(dir) === dir, 'macOS 存储目录不能使用符号链接。');
  const fd = openSync(dir, C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    check(st.isDirectory() && st.uid === process.getuid() && (st.mode & 0o022) === 0 &&
      (!privateOnly || (st.mode & 0o777) === 0o700) && sameObject(st, lstatSync(dir)) &&
      checkedLocalFD(fd) && sameObject(st, fstatSync(fd)) && sameObject(st, lstatSync(dir)),
      'macOS 仅支持当前用户持有、本地 APFS、无扩展 ACL 且非组/他人可写的目录。');
  } finally { closeSync(fd); }
}
export function privateDir() {
  const home = homedir();
  check(localPlatform && home.startsWith('/') && realpathSync(home) === home);
  macDirectory(home);
  const dir = join(home, '.fundlix-private');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = lstatSync(dir);
  check(s.isDirectory() && s.uid === process.getuid() && (s.mode & 0o777) === 0o700,
    '私人库目录须由当前用户持有，权限为 0700，且不能使用符号链接。');
  macDirectory(dir, true);
  return dir;
}
function fileInfo(fd) {
  const s = fstatSync(fd);
  check(s.isFile() && s.uid === process.getuid() && s.nlink === 1 &&
    (s.mode & 0o777) === 0o600 && s.size <= MAX && checkedLocalFD(fd) &&
    (!macLocal || sameObject(s, fstatSync(fd))),
    '请检查文件是否为当前用户持有的独立普通文件，权限须为 0600，大小不能超过 2 MiB。' +
    (macLocal ? 'macOS 还须使用本地 APFS 且无扩展 ACL。' : ''));
}
export function readBytes(file = join(privateDir(), 'vault')) {
  macDirectory(dirname(file));
  const fd = openSync(file, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    fileInfo(fd);
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

// Single writer, full re-seal and atomic replacement. Only ciphertext reaches disk.
function withLock(fn, name, flags) {
  const dir = privateDir();
  const path = join(dir, name);
  const fd = openSync(path, C.O_CREAT | C.O_RDWR | C.O_NOFOLLOW | C.O_NONBLOCK, 0o600);
  try {
    fileInfo(fd);
    const result = acquireLocalLock(fd, flags);
    check(result.status !== 1, '操作正在进行中。请先完成另一个终端的操作，再重试。');
    check(result.status === 0, '无法锁定文件。请运行 fundlix-dsh-memory doctor 并检查文件系统。');
    return fn();
  } finally { closeSync(fd); }
}
export const transaction = fn => withLock(fn, 'lock', ['-n']);
// No terminal prompts inside this short critical section. Serialize approval
// with revoke/lock, including the interval between consuming a request and publishing a grant.
export const grantTransaction = fn => {
  check(linuxLocal, 'DSH 会话分享仅支持 Linux。');
  return withLock(fn, 'grants.lock', ['-w', '2']);
};

function syncDir(dir) {
  const fd = openSync(dir, C.O_DIRECTORY | C.O_RDONLY);
  try { if (macLocal) check(checkedLocalFD(fd)); fsyncSync(fd); } finally { closeSync(fd); }
}
export function backupNew(path, bytes) {
  const dir = dirname(path);
  macDirectory(dir);
  const temp = join(dir, '.fundlix-' + token() + '.tmp');
  try {
    writeNew(temp, bytes);
    check(readBytes(temp).equals(bytes));
    // Publish complete files only. link fails if another backup already exists.
    linkSync(temp, path);
  } finally {
    if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp);
  }
  syncDir(dir);
  check(readBytes(path).equals(bytes));
}
export function ensureNewVault() {
  check(!lstatSync(join(privateDir(), 'vault'), { throwIfNoEntry: false }),
    '私人库已存在，未覆盖。请用 list 查阅原库。恢复备份需使用没有现存库的独立账号。');
}
export function commit(bytes, create) {
  const dir = privateDir(), target = join(dir, 'vault');
  if (create) ensureNewVault();
  else readBytes(target);
  const temp = join(dir, token() + '.tmp');
  try {
    writeNew(temp, bytes);
    renameSync(temp, target);
    syncDir(dir);
    check(readBytes().equals(bytes));
  } finally {
    if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp);
  }
}
export function writeNew(path, bytes) {
  macDirectory(dirname(path));
  const fd = openSync(path, 'wx', 0o600);
  try { if (macLocal) fileInfo(fd); writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
}
export function selected({ id, key, snapshot }) {
  const bytes = readBytes();
  check(idOK(id) && digest(bytes) === snapshot);
  const secret = Buffer.from(key, 'base64');
  try { return validateText(open(secret, JSON.parse(bytes).items[id], id)); }
  finally { secret.fill(0); }
}
export function grantFor(bytes, keys, id) {
  check(idOK(id) && Object.hasOwn(keys, id));
  return { id, key: keys[id], snapshot: digest(bytes) };
}
