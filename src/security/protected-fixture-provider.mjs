// Source-only experiment for invented fixture data. Not a password manager,
// production KDF recommendation, system keychain, or published SDK export.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { canonical, exact, parseJson, requireThat } from '../core/codec.mjs';
import { ownerIdValid } from '../domain/records.mjs';
import { keyIdValid, seal, unseal } from './sealed.mjs';

const SCHEMA = 'fundlix-pass-protected-fixture@1';
const MAX_BYTES = 4096;

function binding(options) {
  exact(options, ['mode', 'ownerId', 'keyId'], 'PASS_KEY_REQUIRED');
  requireThat(options.mode === 'synthetic', 'PASS_SYNTHETIC_ONLY');
  requireThat(ownerIdValid(options.ownerId) && keyIdValid(options.keyId) &&
    options.keyId !== 'fixture-key-cli', 'PASS_KEY_REQUIRED');
  const { ownerId, keyId } = options;
  return { ownerId, keyId };
}

function decode(value, size) {
  requireThat(typeof value === 'string' && value.length <= MAX_BYTES, 'PASS_INTEGRITY');
  const bytes = Buffer.from(value, 'base64');
  try {
    requireThat(bytes.toString('base64') === value && (size === undefined || bytes.length === size),
      'PASS_INTEGRITY');
    return bytes;
  } catch (error) {
    // A rejected decoded candidate key was never assigned to the session's
    // held buffer, so the outer lock cannot clean this local allocation.
    bytes.fill(0);
    throw error;
  }
}

function validateMaterial(material) {
  requireThat(material instanceof Uint8Array && material.byteLength === 32, 'PASS_KEY_UNAVAILABLE');
}

function derive(material, salt) {
  // This format accepts generated, high-entropy 32-byte fixture material,
  // not a human password. Fix the experimental v1 parameters; never take
  // cost parameters from untrusted envelopes.
  validateMaterial(material);
  return scryptSync(material, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 });
}

// Preserve the existing format; only the salt, nonce and wrapping key change.
function wrapFixtureDataKey({ ownerId, keyId }, fixtureUnlockMaterial, dataKey) {
  const salt = randomBytes(16);
  const wrapper = derive(fixtureUnlockMaterial, salt);
  try {
    const wrapped = seal({ schemaVersion: SCHEMA, dataKey: dataKey.toString('base64') },
      { ownerId, keyId, keyProvider: () => wrapper });
    return Buffer.from(canonical({ schemaVersion: SCHEMA, salt: salt.toString('base64'),
      envelope: wrapped.toString('base64') }) + '\n');
  } finally {
    wrapper.fill(0);
  }
}

export function createProtectedFixtureEnvelope(options, fixtureUnlockMaterial) {
  const bound = binding(options);
  validateMaterial(fixtureUnlockMaterial);
  const dataKey = randomBytes(32);
  try {
    return wrapFixtureDataKey(bound, fixtureUnlockMaterial, dataKey);
  } finally {
    dataKey.fill(0);
  }
}

// Source-only rewrap of one explicitly supplied authenticated fixture envelope.
// Never change the DEK, owner or key ID; return encrypted bytes only. No paths,
// writes, automatic activation or invalidation of any prior copy.
export function rewrapProtectedFixtureEnvelope(options, encryptedFixtureBytes,
  oldMaterial, newMaterial) {
  const bound = binding(options);
  validateMaterial(oldMaterial);
  validateMaterial(newMaterial);
  requireThat(!timingSafeEqual(oldMaterial, newMaterial), 'PASS_INVALID_OPERATION');
  const session = createProtectedFixtureSession(options, encryptedFixtureBytes);
  try {
    session.unlock(oldMaterial);
    return wrapFixtureDataKey(bound, newMaterial, session.keyProvider(bound));
  } finally {
    session.lock();
  }
}

export function createProtectedFixtureSession(options, encryptedFixtureBytes) {
  const { ownerId, keyId } = binding(options);
  requireThat(encryptedFixtureBytes instanceof Uint8Array &&
    encryptedFixtureBytes.byteLength <= MAX_BYTES, 'PASS_INTEGRITY');
  // The caller supplies and persists the encrypted artifact explicitly. A
  // session holds its own selected snapshot and never reads or writes a path.
  const snapshot = Buffer.from(encryptedFixtureBytes);
  let held = null;
  function lock() {
    held?.fill(0);
    held = null;
  }
  return Object.freeze({
    lock,
    unlock(material) {
      // A failed re-unlock must not preserve access granted by a prior attempt.
      lock();
      const bundle = parseJson(snapshot, MAX_BYTES, 'PASS_INTEGRITY');
      exact(bundle, ['schemaVersion', 'salt', 'envelope'], 'PASS_INTEGRITY');
      requireThat(bundle.schemaVersion === SCHEMA &&
        Buffer.from(canonical(bundle) + '\n').equals(snapshot), 'PASS_INTEGRITY');
      const salt = decode(bundle.salt, 16), envelope = decode(bundle.envelope);
      const wrapper = derive(material, salt);
      try {
        const payload = unseal(envelope, { ownerId, keyId, keyProvider: () => wrapper });
        exact(payload, ['schemaVersion', 'dataKey'], 'PASS_INTEGRITY');
        requireThat(payload.schemaVersion === SCHEMA, 'PASS_INTEGRITY');
        held = decode(payload.dataKey, 32);
      } finally {
        wrapper.fill(0);
      }
    },
    keyProvider(request) {
      return held && request?.ownerId === ownerId && request?.keyId === keyId ? held : null;
    }
  });
}
