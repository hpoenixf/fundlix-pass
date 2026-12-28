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
import { seal, sealContinuation, unseal, MAX_SEALED_BYTES } from '../security/sealed.mjs';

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

function matchesDirectory(stat, expected) {
  return (
    stat.isDirectory() &&
    stat.uid === BigInt(uid()) &&
    (stat.mode & 0o7777n) === 0o700n &&
    (!expected || (stat.dev === expected.dev && stat.ino === expected.ino))
  );
}

// A local binding is to the selected directory identity, not just its name.
// Ordinary rename/replacement during an open handle must not silently select
// another vault. This is not a complete defence against a hostile same UID
// moving path components between individual filesystem operations.
function safeDirectory(path, expected) {
  const d = resolve(path);
  try {
    const stat = lstatSync(d, { bigint: true });
    requireThat(realpathSync(d) === d && matchesDirectory(stat, expected), 'PASS_UNSAFE_STORAGE');
    return { path: d, dev: stat.dev, ino: stat.ino };
  } catch (e) {
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  }
}
function openBoundDirectory(binding) {
  const handle = openSync(
    binding.path,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  );
  try {
    requireThat(
      matchesDirectory(fstatSync(handle, { bigint: true }), binding),
      'PASS_UNSAFE_STORAGE'
    );
    safeDirectory(binding.path, binding);
    return handle;
  } catch (e) {
    try {
      closeSync(handle);
    } catch {}
    throw e;
  }
}
function samePrivateFile(a, b) {
  return a.isFile() && b.isFile() &&
    a.dev === b.dev && a.ino === b.ino &&
    a.uid === b.uid && a.mode === b.mode &&
    a.size === b.size && a.mtimeNs === b.mtimeNs;
  // A normal writer may clean up its staging hard link: ctime and nlink
  // need not remain unchanged when immutable committed content does.
}

function readPrivate(file, observed) {
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const s = fstatSync(fd, { bigint: true });
    // A pending hard link can still point at the same immutable encrypted
    // committed inode after interruption. This is not writable authority.
    requireThat(
      s.isFile() &&
        s.uid === BigInt(uid()) &&
        (s.mode & 0o7777n) === 0o600n &&
        s.size > 0n &&
        s.size <= BigInt(MAX_SEALED_BYTES),
      'PASS_UNSAFE_STORAGE'
    );
    const b = Buffer.alloc(Number(s.size) + 1);
    let count = 0;
    while (count < b.length) {
      const got = readSync(fd, b, count, b.length - count, null);
      if (!got) break;
      count += got;
    }
    const after = fstatSync(fd, { bigint: true });
    requireThat(
      BigInt(count) === s.size && samePrivateFile(s, after) &&
        samePrivateFile(s, lstatSync(file, { bigint: true })),
      'PASS_INTEGRITY'
    );
    if (observed) observed.stat = s;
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
    const created = safeDirectory(dir);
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
    return safeDirectory(dir, created);
  } catch (e) {
    if (e?.code === 'EEXIST') fail('PASS_VAULT_EXISTS');
    fail(publicCode(e, 'PASS_STORAGE_UNAVAILABLE'));
  }
}

function publish(binding, index, bytes) {
  const dir = binding.path;
  requireThat(integer(index, 0, MAX_GENERATION) && bytes.length <= MAX_SEALED_BYTES, 'PASS_LIMIT');
  const temp = join(dir, 'pending-' + randomUUID() + '.sealed');
  let handle,
    directoryHandle,
    created = false,
    phase = 'prepare';
  try {
    safeDirectory(dir, binding);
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
    directoryHandle = openBoundDirectory(binding);
    phase = 'publish';
    // Local POSIX hard-link creation is the CAS: the next generation cannot
    // overwrite another write, and a partial file is never the committed name.
    linkSync(temp, join(dir, numberName(index)));
    phase = 'sync';
    fsyncSync(directoryHandle);
    // A moved path after link/fsync is an unknown publication outcome, not a
    // successful receipt for whichever vault now occupies the old name.
    safeDirectory(dir, binding);
    phase = 'committed';
  } catch (e) {
    if (phase === 'publish' && e?.code === 'EEXIST') {
      try {
        safeDirectory(dir, binding);
      } catch {
        fail('PASS_OUTCOME_UNKNOWN');
      }
      fail('PASS_GENERATION_CONFLICT');
    }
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
        // Never clean a name in a different directory merely because our old
        // pathname was reused; leave an encrypted pending file for inspection.
        safeDirectory(dir, binding);
        unlinkSync(temp);
      } catch {}
    }
  }
}

// The storage module knows encryption and immutable generations, not business
// schemas. The composing service validates each decoded state and succession.
export function generations(
  { directory, ownerId, keyId, keyProvider, validateState },
  expectedDirectory
) {
  const directoryBinding = safeDirectory(directory, expectedDirectory);
  const dir = directoryBinding.path;
  const binding = { ownerId, keyId, keyProvider };
  function read({ durable = false } = {}) {
    safeDirectory(dir, directoryBinding);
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
    const observed = [];
    for (let i = 0; i < files.length; i++) {
      requireThat(files[i].index === i, 'PASS_HISTORY_INCOMPLETE');
      const evidence = {};
      const file = join(dir, files[i].name);
      const bytes = readPrivate(file, evidence);
      const state = unseal(bytes, binding);
      requireThat(
        state.generation === i && state.previousFileSha256 === (prior?.fileSha256 ?? null),
        'PASS_HISTORY_INCOMPLETE'
      );
      validateState(state, prior?.state ?? null);
      prior = { state, fileSha256: sha256(bytes) };
      if (durable) observed.push({ file, stat: evidence.stat, sha256: prior.fileSha256 });
    }
    safeDirectory(dir, directoryBinding);
    if (durable) {
      // link() makes a complete generation visible before the writer's
      // directory fsync. Never return a racing or recovered receipt merely
      // because the name is visible: independently synchronize that entry.
      let handle;
      try {
        handle = openBoundDirectory(directoryBinding);
        fsyncSync(handle);
        // Receipt-bearing reads must still describe the same committed prefix
        // after durability acknowledgement. A new generation may legitimately
        // extend it; a removed or replaced preceding name is unknown.
        for (const entry of observed) {
          const current = {};
          const bytes = readPrivate(entry.file, current);
          requireThat(
            samePrivateFile(entry.stat, current.stat) && sha256(bytes) === entry.sha256,
            'PASS_OUTCOME_UNKNOWN'
          );
        }
        safeDirectory(dir, directoryBinding);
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
    safeDirectory(dir, directoryBinding);
    requireThat(
      state.generation === original.state.generation + 1 &&
        state.previousFileSha256 === original.fileSha256,
      'PASS_GENERATION_CONFLICT'
    );
    validateState(state, original.state);
    const predecessor = readPrivate(join(dir, numberName(original.state.generation)));
    requireThat(sha256(predecessor) === original.fileSha256, 'PASS_INTEGRITY');
    // Authenticate the same predecessor under the one key used to seal
    // this append. A changed provider key must fail before publication.
    publish(directoryBinding, state.generation, sealContinuation(state, binding, predecessor));
  }
  return Object.freeze({ read, append });
}

// Before creating a directory, validate and encrypt generation zero. An absent
// or invalid key cannot leave behind an unauthenticated empty vault.
export function initializeGenerations(options, state) {
  requireThat(state.generation === 0 && state.previousFileSha256 === null, 'PASS_INTEGRITY');
  options.validateState(state, null);
  const bytes = seal(state, options);
  const directoryBinding = createPrivateDirectory(options.directory);
  publish(directoryBinding, 0, bytes);
  try {
    return generations({ ...options, directory: directoryBinding.path }, directoryBinding);
  } catch {
    fail('PASS_OUTCOME_UNKNOWN');
  }
}
