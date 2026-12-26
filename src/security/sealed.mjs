import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { canonical, exact, fail, parseJson, requireThat } from '../core/codec.mjs';

const SCHEMA = 'fundlix-pass-sealed@1';
export const MAX_STATE_BYTES = 512 * 1024;
export const MAX_SEALED_BYTES = 768 * 1024;
export const keyIdValid = (v) => typeof v === 'string' && /^fixture-key-[a-z0-9-]{1,40}$/u.test(v);

function decode(value, length) {
  requireThat(
    typeof value === 'string' &&
      value.length <= MAX_SEALED_BYTES &&
      /^[A-Za-z0-9+/]*={0,2}$/u.test(value),
    'PASS_INTEGRITY'
  );
  const bytes = Buffer.from(value, 'base64');
  requireThat(
    bytes.toString('base64') === value && (length === undefined || bytes.length === length),
    'PASS_INTEGRITY'
  );
  return bytes;
}

function key({ ownerId, keyId, keyProvider }) {
  requireThat(typeof keyProvider === 'function' && keyIdValid(keyId), 'PASS_KEY_REQUIRED');
  let buffer;
  try {
    buffer = keyProvider({ ownerId, keyId });
  } catch {
    fail('PASS_KEY_UNAVAILABLE');
  }
  requireThat(buffer instanceof Uint8Array && buffer.byteLength === 32, 'PASS_KEY_UNAVAILABLE');
  // Erase only our own temporary copy. This is not a promise of JS/process memory erasure.
  return Buffer.from(buffer);
}
const header = ({ ownerId, keyId, nonce }) => ({
  schemaVersion: SCHEMA,
  mode: 'synthetic',
  ownerId,
  keyId,
  nonce
});

export function seal(state, binding) {
  const plaintext = Buffer.from(canonical(state), 'utf8');
  let secret;
  try {
    requireThat(plaintext.length <= MAX_STATE_BYTES, 'PASS_LIMIT');
    const nonce = randomBytes(12).toString('base64');
    const aad = header({ ...binding, nonce });
    secret = key(binding);
    const cipher = createCipheriv('aes-256-gcm', secret, decode(nonce, 12));
    cipher.setAAD(Buffer.from(canonical(aad)));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.from(
      canonical({
        ...aad,
        ciphertext: ciphertext.toString('base64'),
        tag: cipher.getAuthTag().toString('base64')
      }) + '\n'
    );
  } finally {
    // A denied key or invalid size is also an exit with plaintext allocated.
    secret?.fill(0);
    plaintext.fill(0);
  }
}

export function unseal(bytes, binding) {
  const payload = parseJson(bytes, MAX_SEALED_BYTES, 'PASS_INTEGRITY');
  exact(
    payload,
    ['schemaVersion', 'mode', 'ownerId', 'keyId', 'nonce', 'ciphertext', 'tag'],
    'PASS_INTEGRITY'
  );
  requireThat(
    payload.schemaVersion === SCHEMA && payload.mode === 'synthetic',
    'PASS_SYNTHETIC_ONLY'
  );
  requireThat(
    payload.ownerId === binding.ownerId && payload.keyId === binding.keyId,
    'PASS_SCOPE_DENIED'
  );
  requireThat(Buffer.from(canonical(payload) + '\n').equals(bytes), 'PASS_INTEGRITY');
  const ciphertext = decode(payload.ciphertext);
  requireThat(ciphertext.length <= MAX_STATE_BYTES, 'PASS_LIMIT');
  const nonce = decode(payload.nonce, 12),
    tag = decode(payload.tag, 16);
  const secret = key(binding);
  let updated, finalized, plaintext;
  try {
    const decipher = createDecipheriv('aes-256-gcm', secret, nonce);
    decipher.setAAD(Buffer.from(canonical(header(payload))));
    decipher.setAuthTag(tag);
    // update() can allocate unauthenticated plaintext before final() verifies
    // the tag. Retain each result independently so a failed final is cleaned.
    updated = decipher.update(ciphertext);
    finalized = decipher.final();
    plaintext = Buffer.concat([updated, finalized]);
    const result = parseJson(plaintext, MAX_STATE_BYTES, 'PASS_INTEGRITY');
    requireThat(Buffer.from(canonical(result)).equals(plaintext), 'PASS_INTEGRITY');
    return result;
  } catch {
    fail('PASS_INTEGRITY');
  } finally {
    secret.fill(0);
    updated?.fill(0);
    finalized?.fill(0);
    plaintext?.fill(0);
  }
}

// An append must use the exact same key for the predecessor's authentication
// and the new envelope. A provider can become unavailable or accidentally
// return a different key between logical reads and the append.
export function sealContinuation(state, binding, predecessorBytes) {
  const secret = key(binding);
  try {
    const held = { ...binding, keyProvider: () => secret };
    unseal(predecessorBytes, held);
    return seal(state, held);
  } finally {
    secret.fill(0);
  }
}

// Public, intentionally non-secret deterministic key for the CLI synthetic
// fixture only. It provides no confidentiality for personal records.
export function publicFixtureKeyProvider({ ownerId, keyId }) {
  requireThat(keyId === 'fixture-key-cli', 'PASS_KEY_UNAVAILABLE');
  return createHash('sha256')
    .update(canonical(['fundlix-pass-public-demo-key@1', ownerId]))
    .digest();
}
