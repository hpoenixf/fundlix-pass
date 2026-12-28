// Source-only, explicitly selected immutable envelope file experiment.
// Only generated fixture material; never use for actual credentials or data.
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readSync, realpathSync, unlinkSync, writeFileSync
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { exact, fail, hash, integer, publicCode, requireThat, sha256 } from '../core/codec.mjs';
import { createProtectedFixtureSession } from './protected-fixture-provider.mjs';

const NAME = 'protected-fixture-key.sealed';
const MAX = 4096;

function optionsBinding(options, selection) {
  exact(options, ['mode', 'ownerId', 'keyId', 'directory'], 'PASS_SCOPE_DENIED');
  exact(selection, ['envelopeSha256', 'byteLength'], 'PASS_SELECTION_REQUIRED');
  requireThat(hash(selection.envelopeSha256) && integer(selection.byteLength, 1, MAX),
    'PASS_SELECTION_REQUIRED');
  requireThat(options.mode === 'synthetic', 'PASS_SYNTHETIC_ONLY');
  requireThat(typeof options.directory === 'string' && options.directory.length > 0, 'PASS_UNSAFE_STORAGE');
  return { mode: options.mode, ownerId: options.ownerId, keyId: options.keyId };
}

function validateEnvelope(binding, selection, bytes, fixtureMaterial) {
  requireThat(bytes instanceof Uint8Array && bytes.byteLength === selection.byteLength &&
    sha256(bytes) === selection.envelopeSha256, 'PASS_KEY_ENVELOPE_CONFLICT');
  const session = createProtectedFixtureSession(binding, bytes);
  try { session.unlock(fixtureMaterial); }
  finally { session.lock(); }
}

function privateDirectory(path) {
  requireThat(process.platform === 'linux' && typeof process.getuid === 'function' &&
    typeof constants.O_NOFOLLOW === 'number', 'PASS_PLATFORM_UNQUALIFIED');
  const directory = resolve(path);
  let fd;
  try {
    const s = lstatSync(directory, { bigint: true });
    requireThat(realpathSync(directory) === directory && s.isDirectory() &&
      s.uid === BigInt(process.getuid()) && (s.mode & 0o7777n) === 0o700n, 'PASS_UNSAFE_STORAGE');
    fd = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const check = () => {
      try {
        const held = fstatSync(fd, { bigint: true }), named = lstatSync(directory, { bigint: true });
        requireThat(realpathSync(directory) === directory && [held, named].every(stat =>
          stat.isDirectory() && stat.uid === BigInt(process.getuid()) &&
          (stat.mode & 0o7777n) === 0o700n && stat.dev === s.dev && stat.ino === s.ino),
        'PASS_UNSAFE_STORAGE');
      } catch (error) { fail(publicCode(error, 'PASS_UNSAFE_STORAGE')); }
    };
    check();
    return { directory, fd, check };
  } catch (error) {
    if (fd !== undefined) try { closeSync(fd); } catch {}
    fail(publicCode(error, 'PASS_STORAGE_UNAVAILABLE'));
  }
}

// The private directory alone does not establish that the name still refers to
// the opened envelope. Link-count changes from an identical concurrent writer
// are harmless; compare stable identity, content metadata and permissions.
function sameEnvelopeFile(a, b) {
  return b.isFile() && a.dev === b.dev && a.ino === b.ino && a.uid === b.uid &&
    a.mode === b.mode && a.size === b.size && a.mtimeNs === b.mtimeNs;
}

function readEnvelope(directory, allowMissing = false) {
  let fd;
  directory.check();
  try {
    try {
      fd = openSync(join(directory.directory, NAME),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      if (allowMissing && error?.code === 'ENOENT') { directory.check(); return null; }
      throw error;
    }
    const s = fstatSync(fd, { bigint: true });
    requireThat(s.isFile() && s.uid === BigInt(process.getuid()) && (s.mode & 0o7777n) === 0o600n &&
      s.size > 0n && s.size <= BigInt(MAX), 'PASS_UNSAFE_STORAGE');
    const buf = Buffer.alloc(Number(s.size) + 1);
    let n = 0;
    while (n < buf.length) {
      const count = readSync(fd, buf, n, buf.length - n, null);
      if (!count) break;
      n += count;
    }
    const after = fstatSync(fd, { bigint: true });
    const named = lstatSync(join(directory.directory, NAME), { bigint: true });
    requireThat(n === Number(s.size) && sameEnvelopeFile(s, after) &&
      sameEnvelopeFile(s, named), 'PASS_INTEGRITY');
    directory.check();
    return { bytes: buf.subarray(0, n), identity: s };
  } catch (error) {
    fail(publicCode(error, 'PASS_STORAGE_UNAVAILABLE'));
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch {}
  }
}

function checkedRead(directory, binding, selection, fixtureMaterial) {
  const { bytes, identity } = readEnvelope(directory);
  validateEnvelope(binding, selection, bytes, fixtureMaterial);
  // A visible entry is not a durable receipt until the selected directory is
  // independently synchronized, including recovery of an unknown publication.
  try {
    directory.check(); fsyncSync(directory.fd); directory.check();
    const current = readEnvelope(directory);
    requireThat(sameEnvelopeFile(identity, current.identity) && current.bytes.equals(bytes),
      'PASS_OUTCOME_UNKNOWN');
  } catch { fail('PASS_OUTCOME_UNKNOWN'); }
  return bytes;
}

function receipt(selection) {
  return { schemaVersion: 'fundlix-pass-protected-fixture-file@1',
    status: 'persisted', ...selection };
}

export function persistProtectedFixtureEnvelope(options, selection, envelope, fixtureMaterial) {
  const binding = optionsBinding(options, selection);
  // Invalid input or wrong material cannot make a directory or pending file.
  requireThat(envelope instanceof Uint8Array && envelope.byteLength <= MAX, 'PASS_KEY_ENVELOPE_CONFLICT');
  const bytes = Buffer.from(envelope);
  validateEnvelope(binding, selection, bytes, fixtureMaterial);
  const d = privateDirectory(options.directory);
  let temp, fd, publicationUnconfirmed = false;
  try {
    const existing = readEnvelope(d, true);
    if (existing !== null) {
      checkedRead(d, binding, selection, fixtureMaterial);
      return receipt(selection);
    }
    const next = join(d.directory, 'pending-key-' + randomUUID() + '.sealed');
    d.check();
    fd = openSync(next, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    temp = next; // Clean only our successfully created name.
    const stat = fstatSync(fd);
    requireThat(stat.isFile() && stat.uid === process.getuid() && (stat.mode & 0o7777) === 0o600,
      'PASS_UNSAFE_STORAGE');
    writeFileSync(fd, bytes);
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    d.check();
    // Mark the namespace mutation before calling link: losing its return
    // does not establish that the immutable key envelope was never linked.
    publicationUnconfirmed = true;
    try { linkSync(temp, join(d.directory, NAME)); }
    catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      d.check(); // Definite concurrent-name conflict only for the same directory.
      publicationUnconfirmed = false;
    }
    checkedRead(d, binding, selection, fixtureMaterial);
    return receipt(selection);
  } catch (error) {
    fail(publicationUnconfirmed ? 'PASS_OUTCOME_UNKNOWN' : publicCode(error, 'PASS_STORAGE_UNAVAILABLE'));
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch {}
    if (temp !== undefined) try { d.check(); unlinkSync(temp); } catch {}
    try { closeSync(d.fd); } catch {}
  }
}

// Deliberate recovery returns the selected *encrypted* bytes, never the
// decrypted key or material. The host still explicitly opens its session.
export function readProtectedFixtureEnvelope(options, selection, fixtureMaterial) {
  const binding = optionsBinding(options, selection);
  const d = privateDirectory(options.directory);
  try { return checkedRead(d, binding, selection, fixtureMaterial); }
  finally { try { closeSync(d.fd); } catch {} }
}
