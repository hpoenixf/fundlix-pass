// Single-owner vault. A host receives one record key, never the index key.
import { msg } from './locale.mjs';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { constants as C, closeSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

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
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text.replaceAll('\n', '')) && Buffer.byteLength(text) <= 8192);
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
  check(Object.keys(data).length === 4 && ['format','salt','index','items'].every(k => Object.hasOwn(data,k)));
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

export { macPreview, localAPFS } from './platform.mjs';
import { macPreview, localAPFS, qualified, qualifiedRead, unchanged, darwinLock } from './platform.mjs';
export function privateDir() {
  const home = homedir();
  check(home.startsWith('/') && realpathSync(home) === home);
  check(process.platform === 'linux' || localAPFS(home, true));
  const dir = join(home, '.fundlix-private');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = lstatSync(dir);
  check(s.isDirectory() && s.uid === process.getuid() && (s.mode & 0o7777) === 0o700,
    msg('私人库目录须由当前用户持有，权限为 0700，且不能使用符号链接。', 'Vault directory must be owned by this user, mode 0700, and not a symlink.'));
  if (macPreview) check(localAPFS(dir));
  return dir;
}
function checkFile(fd) {
  const s = fstatSync(fd);
  check(s.isFile() && s.uid === process.getuid() && s.nlink === 1 &&
    (s.mode & 0o7777) === 0o600 && s.size <= MAX,
    msg('请检查文件是否为当前用户持有的独立普通文件，权限须为 0600，大小不能超过 2 MiB。', 'Use a regular file owned by this user, mode 0600, one link, within the size limit.'));
}
function fileInfo(fd) {
  checkFile(fd);
  if (macPreview) check(qualified(fd));
}
export function readBytes(file = join(privateDir(), 'vault')) {
  const fd = openSync(file, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    fileInfo(fd);
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

const staging = /^\.pass-write-[a-f0-9]{32}\.tmp$/;
// Linux 1.1 allowed backups named .pass-write-<hex>.tmp in the vault
// directory. Never infer ownership of those files from the basename alone.
function stagingDir(dir, create) {
  if (macPreview) return dir;
  const path = join(dir, '.pass-staging');
  if (create) mkdirSync(path, { recursive: true, mode: 0o700 });
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st && !create) return;
  check(st?.isDirectory() && st.uid === process.getuid() && (st.mode & 0o7777) === 0o700 &&
    st.dev === lstatSync(dir).dev);
  return path;
}
function reclaimStaging(root, name, flags) {
  if (name !== 'lock' || flags.includes('-s')) return;
  const dir = stagingDir(root, false);
  if (!dir) return;
  for (const file of readdirSync(dir)) {
    if (!staging.test(file)) continue;
    const path = join(dir, file);
    const fd = openSync(path, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    try {
      const opened = fstatSync(fd, { bigint: true });
      fileInfo(fd);
      const current = lstatSync(path, { bigint: true });
      check(current.dev === opened.dev && current.ino === opened.ino && current.ctimeNs === opened.ctimeNs);
      unlinkSync(path);
    } finally { closeSync(fd); }
  }
}

function verifyLock(path, mode) {
  const exclusive = 0x20;
  try { closeSync(openSync(path, mode | exclusive, 0o600)); }
  catch (err) { if (err.code === 'EAGAIN') return; throw err; }
  check(false);
}

// A grant requires an existing vault. Pin all five objects through delivery,
// without creating paths or caching metadata across calls.
export function nativeRead(requestGrant, statusOnly) {
  check(macPreview);
  const home = homedir(), dir = join(home, '.fundlix-private');
  check(home.startsWith('/') && realpathSync(home) === home && realpathSync(dir) === dir);
  const held = [];
  const mode = C.O_RDONLY | C.O_NONBLOCK | C.O_NOFOLLOW;
  function hold(path, open) {
    const fd = open();
    const entry = { path, fd };
    held.push(entry);
    entry.st = fstatSync(fd, { bigint: true });
    return entry;
  }
  const stable = () => held.every(entry => {
    const { path, fd, st } = entry;
    const current = fstatSync(fd, { bigint: true });
    if (!unchanged(st, current)) {
      // Unrelated directory entries may change during IPC. Recheck ACLs
      // on that same directory descriptor before accepting the new ctime.
      if (!st.isDirectory() || st.dev !== current.dev || st.ino !== current.ino ||
          st.mode !== current.mode || st.uid !== current.uid || !qualified(fd, path === home)) return false;
      entry.st = current;
    }
    return unchanged(current, lstatSync(path, { bigint: true }));
  });
  try {
    const directory = path => hold(path, () => openSync(path, mode | C.O_DIRECTORY));
    const root = directory(home), folder = directory(dir);
    const uid = BigInt(process.getuid());
    check(root.st.uid === uid && !(root.st.mode & 0o022n));
    check(folder.st.uid === uid && (folder.st.mode & 0o7777n) === 0o700n);
    const path = join(dir, 'lock');
    const lock = hold(path, () => darwinLock(path, mode, ['-s','-n']));
    checkFile(lock.fd);
    verifyLock(path, mode);
    const file = path => hold(path, () => openSync(path, mode));
    const vault = file(join(dir, 'vault')), agent = file(join(dir, 'PassAgent'));
    checkFile(vault.fd);
    check(qualifiedRead(root.fd, folder.fd, lock.fd, vault.fd, agent.fd) && stable());
    const data = requestGrant(dir, agent.path, agent.st);
    check(stable());
    const bytes = readFileSync(vault.fd);
    check(digest(bytes) === data.snapshot);
    const value = statusOnly ? data.until : openSelected(data, bytes);
    check(stable() && data.until > Date.now());
    return value;
  } finally {
    for (const { fd } of held.reverse()) closeSync(fd);
  }
}

// Single writer, full re-seal and atomic replacement. Only ciphertext reaches disk.
function withLock(fn, name, flags) {
  const dir = privateDir();
  const path = join(dir, name);
  const mode = C.O_CREAT | C.O_RDWR | C.O_NOFOLLOW | C.O_NONBLOCK;
  if (macPreview) {
    let fd;
    try {
      fd = darwinLock(path, mode, flags);
      fileInfo(fd);
      verifyLock(path, mode);
      if (!flags.includes('-s')) syncDir(dir);
    } catch (err) {
      if (fd !== undefined) closeSync(fd);
      if (err.code === 'EAGAIN') throw new Guidance(msg('操作正在进行中。私人库正忙。', 'Vault busy.'));
      throw err;
    }
    try {
      reclaimStaging(dir, name, flags);
      return fn();
    } finally { closeSync(fd); }
  }
  const fd = openSync(path, mode, 0o600);
  try {
    fileInfo(fd);
    const result = spawnSync('/usr/bin/flock', [...flags, '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] });
    check(result.status !== 1, msg('操作正在进行中。请先完成另一个终端的操作，再重试。', 'Vault busy. Finish the other operation and retry.'));
    check(result.status === 0, msg('无法锁定文件。请运行 fundlix-pass-memory doctor 并检查文件系统。', 'Cannot lock file. Check the filesystem and run fundlix-pass-memory doctor.'));
    reclaimStaging(dir, name, flags);
    return fn();
  } finally { closeSync(fd); }
}
export const readTransaction = fn => withLock(fn, 'lock', ['-s', '-n']);
export const transaction = fn => withLock(fn, 'lock', ['-n']);
// No terminal prompts inside this short critical section. Serialize approval
// with revoke/lock, including the interval between consuming a request and publishing a grant.
export const grantTransaction = fn => withLock(fn, 'grants.lock', ['-w', '2']);

function syncDir(dir) {
  const fd = openSync(dir, C.O_DIRECTORY | C.O_RDONLY | C.O_NOFOLLOW);
  try { if (macPreview) check(qualified(fd)); fsyncSync(fd); } finally { closeSync(fd); }
}
export function backupNew(path, bytes) {
  check(!/^\.pass-write-[a-f0-9]{32}\.tmp$/i.test(basename(path)));
  const dir = dirname(path);
  if (macPreview) check(localAPFS(dir));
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
    msg('私人库已存在，未覆盖。请用 list 查阅原库。恢复备份需使用没有现存库的独立账号。', 'Existing vault preserved. Use list or restore in an empty account.'));
}
export function commit(bytes, create) {
  const dir = privateDir(), target = join(dir, 'vault');
  if (create) ensureNewVault();
  else readBytes(target);
  const stage = stagingDir(dir, true);
  const temp = join(stage, '.pass-write-' + token() + '.tmp');
  try {
    writeNew(temp, bytes);
    renameSync(temp, target);
    syncDir(dir);
    if (stage !== dir) syncDir(stage);
    check(readBytes().equals(bytes));
  } finally {
    if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp);
  }
}
export function writeNew(path, bytes) {
  const fd = openSync(path, 'wx', 0o600);
  try { fileInfo(fd); writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
}
export function selected(data) {
  const bytes = readBytes();
  check(digest(bytes) === data.snapshot);
  return openSelected(data, bytes);
}
function openSelected({ id, key }, bytes) {
  check(idOK(id));
  const secret = Buffer.from(key, 'base64');
  try { return validateText(open(secret, JSON.parse(bytes).items[id], id)); }
  finally { secret.fill(0); }
}
export function grantFor(bytes, keys, id) {
  check(idOK(id) && Object.hasOwn(keys, id));
  return { id, key: keys[id], snapshot: digest(bytes) };
}
