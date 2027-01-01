// Explicit, local Apple Silicon build. No lifecycle hooks, downloads or credentials.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants as C, copyFileSync, fstatSync, lstatSync,
  mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { msg } from './locale.mjs';
import { check, privateDir, macPreview, Guidance } from './vault.mjs';
import { darwinLock, qualified, localAPFS } from './platform.mjs';
import { verifyAgent } from './grants.mjs';

const source = fileURLToPath(new URL('./PassAgent.swift', import.meta.url));
export const hasSource = () => lstatSync(source, { throwIfNoEntry: false })?.isFile() === true;
export const pluginHint = () => msg('请安装 @fundlix/pass-plugins 或 @fundlix/dsh-pass 并使用其命令行工具。',
  'Install @fundlix/pass-plugins or @fundlix/dsh-pass and use its CLI.');
const env = { PATH: '/usr/bin:/bin', LC_ALL: 'C' };
export const toolsHint = () => msg('请安装 Apple 命令行工具并检查 Swift、Python 3、lipo 和 codesign。运行 xcode-select --install。',
  'Install Apple Command Line Tools with xcode-select --install. Check Swift, Python 3, lipo and codesign.');
export function toolchain() {
  return macPreview && ['/usr/bin/swiftc', '/usr/bin/python3'].every(bin =>
    spawnSync(bin, ['--version'], { env, timeout: 10000, stdio: 'ignore' }).status === 0) &&
    ['lipo', 'codesign'].every(tool => spawnSync('/usr/bin/xcrun', ['--find', tool],
      { env, timeout: 5000, stdio: 'ignore' }).status === 0);
}
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
function inspect(path) {
  verifyAgent(path);
  const arch = spawnSync('/usr/bin/lipo', ['-archs', path], { env, encoding: 'utf8', timeout: 5000 });
  check(arch.status === 0 && arch.stdout.trim() === 'arm64');
  return digest(path);
}
export function setup() {
  check(macPreview, msg('需要 Apple Silicon Mac 和 Node.js 24.24+ (24.x) / 26.11.1+ (26.x)。', 'Requires Apple Silicon and Node.js 24.24+ (24.x) / 26.11.1+ (26.x).'));
  check(hasSource(), pluginHint());
  check(toolchain(), toolsHint());
  check(localAPFS(homedir(), true), msg('请检查主目录是否属于当前用户、位于本地 APFS 且权限与 ACL 合规。',
    'Check home directory ownership, local APFS, permissions and ACLs.'));
  const dir = privateDir();
  let lock, stage;
  try {
    // The foreground server holds the same Darwin lock for its entire life.
    lock = darwinLock(join(dir, 'agent.lock'), C.O_RDWR | C.O_CREAT | C.O_NOFOLLOW | C.O_NONBLOCK, []);
    const st = fstatSync(lock);
    check(st.isFile() && st.nlink === 1 && st.uid === process.getuid() && (st.mode & 0o7777) === 0o600 && qualified(lock));
    stage = mkdtempSync(join(dir, '.pass-build-'));
    const next = join(stage, 'PassAgent'), current = join(dir, 'PassAgent');
    const build = spawnSync('/usr/bin/swiftc', ['-O', '-target', 'arm64-apple-macosx13.0',
      '-module-cache-path', join(stage, 'modules'), source, '-o', next], {
      env: { ...env, HOME: stage, TMPDIR: stage }, cwd: stage, timeout: 180000, stdio: 'ignore'
    });
    check(build.status === 0, msg('Swift 编译失败。', 'Swift build failed. ') + toolsHint());
    chmodSync(next, 0o700);
    const sha = inspect(next);
    if (lstatSync(current, { throwIfNoEntry: false })) {
      const old = inspect(current);
      if (old === sha) return sha;
      const backup = join(dir, 'PassAgent.previous-' + old);
      if (!lstatSync(backup, { throwIfNoEntry: false })) {
        const copy = join(stage, 'previous');
        copyFileSync(current, copy, C.COPYFILE_EXCL);
        chmodSync(copy, 0o700);
        check(inspect(copy) === old);
        renameSync(copy, backup);
      }
      check(inspect(backup) === old);
    }
    renameSync(next, current);
    return sha;
  } catch (error) {
    if (error instanceof Guidance) throw error;
    throw new Guidance(msg('请先用 Ctrl+C 停止 serve，再检查目录权限和组件签名。', 'Stop serve with Ctrl+C first. Check directory permissions and helper signature.'));
  } finally {
    if (lock !== undefined) closeSync(lock);
    if (stage) rmSync(stage, { recursive: true, force: true });
  }
}
