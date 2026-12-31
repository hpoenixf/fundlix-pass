import { spawnSync } from 'node:child_process';
import { check, token, grantTransaction } from './vault.mjs';

const group = 'fundlix-dsh-private-v1-' + process.getuid?.();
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
function put(code, type, data, ttl) {
  const payload = Buffer.from(JSON.stringify({ ...data, until: Date.now() + ttl * 1000 }));
  try {
    const id = ctl(['padd', 'user', name(code, type), ring(true)], payload);
    try {
      ctl(['timeout', id, String(ttl)]);
      ctl(['setperm', id, '0x3f000000']);
    } catch (err) {
      retire(id);
      throw err;
    }
  } finally { payload.fill(0); }
}
function find(code, type) {
  const groupId = ring();
  return groupId && ctl(['search', groupId, 'user', name(code, type)]);
}
export function get(code, type) {
  const id = find(code, type);
  check(id);
  const data = JSON.parse(ctl(['pipe', id]));
  check(data.until > Date.now());
  return data;
}
export function request() {
  return grantTransaction(() => {
    const code = token();
    put(code, 'request', { purpose: 'dsh-context' }, 180);
    return code;
  });
}
export function preflight(code) {
  const req = get(code, 'request');
  check(req.purpose === 'dsh-context');
  return req.until;
}
export function approve(code, grant) {
  return grantTransaction(() => {
    preflight(code);
    retire(find(code, 'request'));
    put(code, 'grant', grant, 300);
  });
}
export function revoke(code) {
  return grantTransaction(() => {
    // Approval consumes the request before writing its grant under the same
    // lock. Prefer the live grant, and only inspect the request if needed.
    const id = find(code, 'grant') ?? find(code, 'request');
    if (!id) return false;
    retire(id);
    return true;
  });
}
export function lock() {
  return grantTransaction(() => {
    const id = ring();
    if (id) ctl(['clear', id]);
  });
}


function retire(id) {
  const parent = ring();
  ctl(['revoke', id]);
  // Revocation is authoritative. Cleanup may race with kernel GC.
  try { if (parent) ctl(['unlink', id, parent]); } catch {}
}
