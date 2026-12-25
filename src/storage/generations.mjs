import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail, integer, publicCode, requireThat, sha256 } from '../core/codec.mjs';
import { seal, unseal, MAX_SEALED_BYTES } from '../security/sealed.mjs';

export const MAX_GENERATION = 128;
const numberName = (n) => 'generation-' + String(n).padStart(6, '0') + '.sealed';
const namePattern = /^generation-(\d{6})\.sealed$/u;
const pendingPattern = /^pending-[a-f0-9-]{36}\.sealed$/u;
const uid = () => {
  requireThat(
    process.platform === 'linux' &&
      typeof process.getuid === 'function' &&
      typeof constants.O_NOFOLLOW === 'number',
    'PASS_PLATFORM_UNQUALIFIED'
  );
  return process.getuid();
};

function safeDirectory(path) {
  const d = resolve(path);
  let s;
  try {
    s = lstatSync(d);
    requireThat(
      realpathSync(d) === d && s.isDirectory() && s.uid === uid() && (s.mode & 0o7777) === 0o700,
      'PASS_UNSAFE_STORAGE'
    );
  } catch (e) {
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  }
  return d;
}
function readPrivate(file) {
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const s = fstatSync(fd);
    // A pending hard link can still point at the same immutable encrypted
    // committed inode after interruption. This is not writable authority.
    requireThat(
      s.isFile() &&
        s.uid === uid() &&
        (s.mode & 0o7777) === 0o600 &&
        s.size > 0 &&
        s.size <= MAX_SEALED_BYTES,
      'PASS_UNSAFE_STORAGE'
    );
    const b = Buffer.alloc(s.size + 1);
    let count = 0;
    while (count < b.length) {
      const got = readSync(fd, b, count, b.length - count, null);
      if (!got) break;
      count += got;
    }
    const after = fstatSync(fd);
    requireThat(
      count === s.size && after.size === s.size && after.mtimeMs === s.mtimeMs,
      'PASS_INTEGRITY'
    );
    return b.subarray(0, count);
  } catch (e) {
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
  }
}

function createPrivateDirectory(path) {
  const dir = resolve(path);
  uid();
  try {
    requireThat(realpathSync(dirname(dir)) === dirname(dir), 'PASS_UNSAFE_STORAGE');
    mkdirSync(dir, { mode: 0o700 });
    // Make the new vault directory entry durable before publishing its first
    // generation. An incomplete new directory is never implicitly reopened.
    let parent;
    try {
      parent = openSync(
        dirname(dir),
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
      );
      fsyncSync(parent);
    } finally {
      if (parent !== undefined) {
        try {
          closeSync(parent);
        } catch {}
      }
    }
    return safeDirectory(dir);
  } catch (e) {
    if (e?.code === 'EEXIST') fail('PASS_VAULT_EXISTS');
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  }
}

function publish(dir, index, bytes) {
  requireThat(integer(index, 0, MAX_GENERATION) && bytes.length <= MAX_SEALED_BYTES, 'PASS_LIMIT');
  const temp = join(dir, 'pending-' + randomUUID() + '.sealed');
  let handle,
    directoryHandle,
    created = false,
    phase = 'prepare';
  try {
    handle = openSync(
      temp,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600
    );
    created = true;
    const st = fstatSync(handle);
    requireThat(
      st.isFile() && st.uid === uid() && (st.mode & 0o7777) === 0o600,
      'PASS_UNSAFE_STORAGE'
    );
    writeFileSync(handle, bytes);
    fsyncSync(handle);
    closeSync(handle);
    handle = undefined;
    directoryHandle = openSync(
      dir,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
    );
    phase = 'publish';
    // Local POSIX hard-link creation is the CAS: the next generation cannot
    // overwrite another write, and a partial file is never the committed name.
    linkSync(temp, join(dir, numberName(index)));
    phase = 'sync';
    fsyncSync(directoryHandle);
    phase = 'committed';
  } catch (e) {
    if (phase === 'publish' && e?.code === 'EEXIST') fail('PASS_GENERATION_CONFLICT');
    // No speculative replay after the namespace-commit boundary.
    if (phase === 'publish' || phase === 'sync') fail('PASS_OUTCOME_UNKNOWN');
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  } finally {
    if (handle !== undefined) {
      try {
        closeSync(handle);
      } catch {}
    }
    if (directoryHandle !== undefined) {
      try {
        closeSync(directoryHandle);
      } catch {}
    }
    // Only clean the unique staged file created by this process. A crashed
    // process's encrypted pending files are intentionally not guessed at.
    if (created) {
      try {
        unlinkSync(temp);
      } catch {}
    }
  }
}

// The storage module knows encryption and immutable generations, not business
// schemas. The composing service validates each decoded state and succession.
export function generations({ directory, ownerId, keyId, keyProvider, validateState }) {
  const dir = safeDirectory(directory);
  const binding = { ownerId, keyId, keyProvider };
  function read({ durable = false } = {}) {
    safeDirectory(dir);
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      fail('PASS_STORAGE_UNAVAILABLE');
    }
    requireThat(entries.length <= MAX_GENERATION * 4 + 1, 'PASS_LIMIT');
    const files = [];
    for (const name of entries) {
      const match = namePattern.exec(name);
      if (match) files.push({ name, index: Number(match[1]) });
      else requireThat(pendingPattern.test(name), 'PASS_UNSAFE_STORAGE');
    }
    files.sort((a, b) => a.index - b.index);
    requireThat(files.length > 0, 'PASS_VAULT_INCOMPLETE');
    requireThat(files.length <= MAX_GENERATION + 1, 'PASS_LIMIT');
    let prior = null;
    for (let i = 0; i < files.length; i++) {
      requireThat(files[i].index === i, 'PASS_HISTORY_INCOMPLETE');
      const bytes = readPrivate(join(dir, files[i].name));
      const state = unseal(bytes, binding);
      requireThat(
        state.generation === i && state.previousFileSha256 === (prior?.fileSha256 ?? null),
        'PASS_HISTORY_INCOMPLETE'
      );
      validateState(state, prior?.state ?? null);
      prior = { state, fileSha256: sha256(bytes) };
    }
    if (durable) {
      // link() makes a complete generation visible before the writer's
      // directory fsync. Never return a racing or recovered receipt merely
      // because the name is visible: independently synchronize that entry.
      let handle;
      try {
        handle = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        fsyncSync(handle);
      } catch {
        fail('PASS_OUTCOME_UNKNOWN');
      } finally {
        if (handle !== undefined) {
          try {
            closeSync(handle);
          } catch {}
        }
      }
    }
    return prior;
  }
  function append(original, state) {
    requireThat(
      state.generation === original.state.generation + 1 &&
        state.previousFileSha256 === original.fileSha256,
      'PASS_GENERATION_CONFLICT'
    );
    validateState(state, original.state);
    publish(dir, state.generation, seal(state, binding));
  }
  return Object.freeze({ read, append });
}

// Before creating a directory, validate and encrypt generation zero. An absent
// or invalid key cannot leave behind an unauthenticated empty vault.
export function initializeGenerations(options, state) {
  requireThat(state.generation === 0 && state.previousFileSha256 === null, 'PASS_INTEGRITY');
  options.validateState(state, null);
  const bytes = seal(state, options);
  const dir = createPrivateDirectory(options.directory);
  publish(dir, 0, bytes);
  return generations({ ...options, directory: dir });
}
