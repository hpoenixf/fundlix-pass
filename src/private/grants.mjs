import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { lstatSync, openSync, closeSync, constants as C, fstatSync, realpathSync } from 'node:fs';
import { qualified } from './platform.mjs';
import { selected, check, token, grantTransaction, readTransaction, readBytes, privateDir, macPreview, localAPFS } from './vault.mjs';

// The reviewed native executable is installed separately in the owner's
// private directory. Never resolve it via PATH or a project/environment hook.
function nativeEndpoint() {
  check(macPreview);
  const cwd = join(homedir(), '.fundlix-private');
  const bin = join(cwd, 'PassAgent');
  check(realpathSync(cwd) === cwd);
  const dir = lstatSync(cwd), st = lstatSync(bin, { bigint: true });
  check(dir.isDirectory() && (dir.mode & 0o7777) === 0o700 && dir.uid === process.getuid());
  check(localAPFS(cwd) && localAPFS(homedir(), true));
  verifyAgent(bin, st);
  return { bin, cwd, env: { LC_ALL: 'C' } };
}
export function verifyAgent(bin, st = lstatSync(bin, { bigint: true })) {
  check(st.isFile() && st.uid === BigInt(process.getuid()) && st.nlink === 1n && (st.mode & 0o7777n) === 0o700n);
  const fd = openSync(bin, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    check(st.dev === opened.dev && st.ino === opened.ino && qualified(fd));
    check(spawnSync('/usr/bin/codesign', ['--verify', '--strict', bin], {
      timeout: 1200, stdio: 'ignore', env: { LC_ALL: 'C' }
    }).status === 0);
    const current = lstatSync(bin, { bigint: true });
    check(current.dev === st.dev && current.ino === st.ino && current.ctimeNs === st.ctimeNs);
  } finally { closeSync(fd); }
}
export function serve() {
  const { bin, cwd, env } = nativeEndpoint();
  check(cwd === privateDir());
  process.chdir(cwd);
  process.execve(bin, [bin, 'serve'], env);
}
function native(action, code, target, grant, owner) {
  const { bin, cwd, env } = nativeEndpoint();
  const input = Buffer.from(JSON.stringify({ action, code, target, grant, owner }));
  try {
    const r = spawnSync(bin, [], { cwd, env, input, maxBuffer: 2048, timeout: 1200, killSignal: 'SIGKILL' });
    try {
      check(r.status === 0);
      return JSON.parse(r.stdout);
    } finally { r.stdout?.fill(0); }
  } finally { input.fill(0); }
}
export function sharingAvailable() {
  if (process.platform === 'linux') return true;
  try { return native('ping').ok === true; } catch { return false; }
}
const group = 'fundlix-pass-private-v2-' + process.getuid?.();
// The plugin and the terminal must use the same system tool, regardless of
// which project-local executables an npm script or the host adds to PATH.
export const keyctl = '/usr/bin/keyctl';
function ctl(args, input) {
  const result = spawnSync(keyctl, args, {
    input, timeout: 2000, maxBuffer: 4096, env: { LC_ALL: 'C' }
  });
  // Distinguish a missing entry from a failed lookup. Never create a second
  // ring on a permission failure or report a successful clear of a new ring.
  if (args[0] === 'search' && result.status === 1) {
    const reason = result.stderr.toString().trim();
    if (reason === 'keyctl_search: Required key not available') return undefined;
    // The kernel may retain a revoked request until garbage collection.
    // It must not prevent looking up the active grant for the same code.
    if (args[2] === 'user' && ['keyctl_search: Key has been revoked',
      'keyctl_search: Key has expired'].includes(reason)) return undefined;
  }
  check(result.status === 0);
  try { return result.stdout.toString().trim(); }
  finally { result.stdout.fill(0); }
}
function ring(create = false) {
  const found = ctl(['search', '@s', 'keyring', group]);
  if (found || !create) return found;
  const id = ctl(['newring', group, '@s']);
  ctl(['setperm', id, '0x3f000000']);
  return id;
}
function name(code, type) {
  check(typeof code === 'string' && /^[0-9a-f]{32}$/.test(code));
  return 'pass-' + type + '-' + code;
}
function put(parent, code, type, data, ttl) {
  const payload = Buffer.from(JSON.stringify({ ...data, until: Date.now() + ttl * 1000 }));
  try {
    const id = ctl(['padd', 'user', name(code, type), parent], payload);
    try {
      ctl(['timeout', id, String(ttl)]);
      ctl(['setperm', id, '0x3f000000']);
    } catch (err) {
      retire(parent, id);
      throw err;
    }
  } finally { payload.fill(0); }
}
function find(groupId, code, type) {
  return groupId && ctl(['search', groupId, 'user', name(code, type)]);
}
function get(id) {
  check(id);
  const data = JSON.parse(ctl(['pipe', id]));
  check(data.until > Date.now());
  return data;
}
const hosts = ['dsh', 'codex', 'opencode'];
function scope(host, session) {
  check(hosts.includes(host) && typeof session === 'string' && /^[A-Za-z0-9._:-]{1,256}$/.test(session));
  return { host, binding: createHash('sha256').update(host + '\0' + session).digest('hex') };
}
function match(data, expected) {
  check(data.host === expected.host && data.binding === expected.binding);
  return data;
}
export function request(host, session, owner) {
  const target = scope(host, session);
  if (macPreview) {
    const code = token();
    check(native('request', code, target, undefined, host === 'dsh' ? process.pid : owner).ok);
    return code;
  }
  check(process.platform === 'linux');
  return grantTransaction(() => {
    const code = token();
    const parent = ring(true);
    put(parent, code, 'request', target, 180);
    // Some headless clients omit blocked-turn receipts. Keep the latest
    // locator only in the session keyring, never the thread ID or record.
    if (host === 'codex') {
      try { put(parent, target.binding.slice(0, 32), 'receipt', { code }, 180); }
      catch (error) { retire(parent, find(parent, code, 'request')); throw error; }
    }
    return code;
  });
}
export function preflight(code) {
  const { host, binding, until } = macPreview ? native('preflight', code) : get(find(ring(), code, 'request'));
  check(hosts.includes(host) && /^[a-f0-9]{64}$/.test(binding));
  return { host, binding, until };
}
export function pendingCodex(session) {
  const target = scope('codex', session);
  if (macPreview) return { code: native('pending', undefined, target).code, fingerprint: target.binding.slice(0, 12) };
  return grantTransaction(() => {
    const parent = ring();
    const { code } = get(find(parent, target.binding.slice(0, 32), 'receipt'));
    match(get(find(parent, code, 'request')), target);
    return { code, fingerprint: target.binding.slice(0, 12) };
  });
}
export function approve(code, grant) {
  if (macPreview) {
    const { host, binding } = preflight(code);
    check(native('approve', code, { host, binding }, grant).ok);
    return;
  }
  return grantTransaction(() => {
    const parent = ring();
    const id = find(parent, code, 'request');
    const { host, binding } = get(id);
    check(hosts.includes(host) && /^[a-f0-9]{64}$/.test(binding));
    retire(parent, id);
    removeReceipt(parent, code, { host, binding });
    put(parent, code, 'grant', { ...grant, host, binding }, 300);
  });
}
export function revoke(code) {
  if (macPreview) return native('revoke', code).revoked;
  return grantTransaction(() => {
    // Approval consumes the request before writing its grant under the same
    // lock. Prefer the live grant, and only inspect the request if needed.
    const parent = ring();
    const grant = find(parent, code, 'grant');
    const id = grant ?? find(parent, code, 'request');
    if (!id) return false;
    let request;
    if (!grant) {
      // Never make revocation depend on a readable receipt or request.
      try { request = get(id); } catch {}
    }
    retire(parent, id);
    if (request) removeReceipt(parent, code, request);
    return true;
  });
}
export function lock() {
  if (macPreview) return check(native('lock').ok);
  return grantTransaction(() => {
    let failed = false;
    for (const name of [group, 'fundlix-dsh-private-v1-' + process.getuid()]) {
      try {
        const id = ctl(['search', '@s', 'keyring', name]);
        if (id) ctl(['clear', id]);
      } catch { failed = true; }
    }
    check(!failed);
  });
}

function removeReceipt(parent, code, { host, binding }) {
  if (host !== 'codex') return;
  // A newer pending request can already own this thread's locator.
  // Its expiry or cleanup failure must not undo an authoritative revocation.
  try {
    const id = find(parent, binding.slice(0, 32), 'receipt');
    if (id && get(id).code === code) retire(parent, id);
  } catch {}
}
function retire(parent, id) {
  ctl(['revoke', id]);
  // Revocation is authoritative. Cleanup may race with kernel GC.
  try { if (parent) ctl(['unlink', id, parent]); } catch {}
}

// The adapter supplies the session from its host, never from tool arguments.
// One-shot reads retire the grant before returning any text to the caller.
export function channel(host, session, owner) {
  const target = scope(host, session);
  if (macPreview) {
    // The service serializes state transitions. A shared vault lock spans
    // snapshot comparison and delivery. Revocation never waits on a TTY.
    const access = (action, code) => readTransaction(() => {
      const data = native(action, code, target);
      const memory = selected(data);
      check(data.until > Date.now());
      return memory;
    });
    return {
      request: () => request(host, session, owner),
      pending: code => match(preflight(code), target).until,
      approved: code => readTransaction(() => {
        const { snapshot, until } = native('status', code, target);
        check(createHash('sha256').update(readBytes()).digest('hex') === snapshot && until > Date.now());
        return until;
      }),
      read: code => access('read', code),
      consume: code => access('consume', code),
      clear(code) {
        const result = native('clear', code, target);
        if (host === 'opencode' && result.absent === true) return false;
        check(result.ok === true);
        return true;
      }
    };
  }
  check(process.platform === 'linux');
  const grant = code => match(get(find(ring(), code, 'grant')), target);
  return {
    request: () => request(host, session),
    pending: code => match(preflight(code), target).until,
    approved(code) {
      const data = grant(code);
      selected(data);
      return data.until;
    },
    read(code) {
      check(host === 'dsh');
      return selected(grant(code));
    },
    consume: code => grantTransaction(() => {
      const parent = ring();
      const id = find(parent, code, 'grant');
      const data = match(get(id), target);
      const memory = selected(data);
      retire(parent, id);
      check(Date.now() < data.until);
      return memory;
    }),
    clear: code => grantTransaction(() => {
      const parent = ring();
      check(parent);
      const id = find(parent, code, 'grant') ?? find(parent, code, 'request');
      if (!id && host === 'opencode') return false;
      match(get(id), target);
      retire(parent, id);
      removeReceipt(parent, code, target);
      return true;
    })
  };
}
