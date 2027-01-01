import { constants as C, openSync, fstatSync, closeSync, lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function supportedNode(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor, patch] = version.split('.').map(Number);
  return (major === 24 && minor >= 24) || (major === 26 && (minor > 11 || (minor === 11 && patch >= 1)));
}
export const macPreview = process.platform === 'darwin' && process.arch === 'arm64' &&
  process.env.FUNDLIX_PASS_MACOS_PREVIEW !== '0' && supportedNode(process.versions.node);

const metadata = fileURLToPath(new URL('./mac-storage.py', import.meta.url));
export const unchanged = (a, b) => ['dev','ino','mode','uid','nlink','ctimeNs'].every(k => a[k] === b[k]);
function qualify(fds, args) {
  if (!macPreview) return false;
  const before = fds.map(fd => fstatSync(fd, { bigint: true }));
  const result = spawnSync('/usr/bin/python3', ['-ISB', metadata, ...args], {
    stdio: ['ignore', 'ignore', 'ignore', ...fds], timeout: 3000, env: { LC_ALL: 'C' }
  });
  return result.status === 0 && fds.every((fd, i) => unchanged(before[i], fstatSync(fd, { bigint: true })));
}
export const qualified = (fd, home = false) => qualify([fd], home ? ['--home'] : []);
export const qualifiedRead = (home, dir, lock, vault, agent) =>
  qualify([home, dir, lock, vault, agent], ['--read']);

export function localAPFS(path, home = false) {
  if (!macPreview) return false;
  let fd;
  try {
    fd = openSync(path, C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW | C.O_NONBLOCK);
    const st = fstatSync(fd, { bigint: true });
    if (st.uid !== BigInt(process.getuid()) || (st.mode & 0o022n) || !qualified(fd, home)) return false;
    const current = lstatSync(path, { bigint: true });
    return st.dev === current.dev && st.ino === current.ino;
  } catch { return false; }
  finally { if (fd !== undefined) closeSync(fd); }
}

// Darwin fcntl.h O_SHLOCK / O_EXLOCK. O_NONBLOCK keeps interactive writes
// immediate. Only the short grants transaction can wait, for up to two seconds.
export function darwinLock(path, mode, flags) {
  const lock = flags.includes('-s') ? 0x10 : 0x20;
  const deadline = performance.now() + (flags.includes('-w') ? 2000 : 0);
  const wait = new Int32Array(new SharedArrayBuffer(4));
  while (true) {
    try { return openSync(path, mode | lock, 0o600); }
    catch (error) {
      const remaining = deadline - performance.now();
      if (error.code !== 'EAGAIN' || remaining <= 0) throw error;
      Atomics.wait(wait, 0, 0, Math.min(remaining, 20));
    }
  }
}
