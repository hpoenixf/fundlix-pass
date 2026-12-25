import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  lstatSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { canonical } from '../src/core/codec.mjs';
import { openPass } from '../src/service/pass.mjs';
import { fixture, memory, newRequest, owner } from './fixtures.mjs';

const rejects = (f, code) => assert.throws(f, (e) => e.code === code);
const filename = (n) => 'generation-' + String(n).padStart(6, '0') + '.sealed';

test('standard authenticated encryption protects synthetic snapshot bytes; wrong or revoked key fails closed', (t) => {
  const f = fixture(t);
  const first = f.pass.create(newRequest(0, 'save-one', memory()));
  const dir = f.options.directory;
  const names = readdirSync(dir).sort();
  assert.deepEqual(names, [filename(0), filename(1)]);
  assert.equal(lstatSync(dir).mode & 0o777, 0o700);
  const envelopes = names.map((name) => {
    const path = join(dir, name),
      data = readFileSync(path, 'utf8');
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
    assert.doesNotMatch(data, /dewdrop tea|fundlix-pass-record|operationId|self-reported/iu);
    assert.doesNotMatch(data, new RegExp(f.key.toString('hex'), 'u'));
    return JSON.parse(data);
  });
  assert.notEqual(envelopes[0].nonce, envelopes[1].nonce);
  assert.equal(Buffer.from(envelopes[1].nonce, 'base64').length, 12);
  assert.equal(Buffer.from(envelopes[1].tag, 'base64').length, 16);
  rejects(() => openPass({ ...f.options, keyProvider: () => randomBytes(32) }), 'PASS_INTEGRITY');
  rejects(() => openPass({ ...f.options, keyProvider: () => null }), 'PASS_KEY_UNAVAILABLE');
  rejects(
    () =>
      openPass({
        ...f.options,
        keyProvider: () => {
          throw Error('fixture-only not available');
        }
      }),
    'PASS_KEY_UNAVAILABLE'
  );
  const latest = join(dir, filename(1)),
    original = readFileSync(latest);
  const sealed = envelopes[1],
    body = Buffer.from(sealed.ciphertext, 'base64');
  body[0] ^= 1;
  writeFileSync(latest, canonical({ ...sealed, ciphertext: body.toString('base64') }) + '\n');
  rejects(() => openPass(f.options), 'PASS_INTEGRITY');
  writeFileSync(latest, original);
  const cold = openPass(f.options);
  assert.deepEqual(cold.receipt({ operationId: first.operationId }), first);
  assert.equal(cold.verify().generation, 1);
});

test('cold copy is readable with original owner/key, unsafe path, permissions or incomplete history fail closed', (t) => {
  const f = fixture(t);
  f.pass.create(newRequest(0, 'one', memory()));
  f.pass.create(newRequest(1, 'two', memory('fixture: another sample')));
  const copy = join(f.root, 'restored');
  cpSync(f.options.directory, copy, { recursive: true, preserveTimestamps: true });
  chmodSync(copy, 0o700);
  const restored = openPass({ ...f.options, directory: copy });
  assert.deepEqual(restored.verify(), f.pass.verify());
  const alias = join(f.root, 'alias');
  symlinkSync(f.options.directory, alias, 'dir');
  rejects(() => openPass({ ...f.options, directory: alias }), 'PASS_UNSAFE_STORAGE');
  const latest = join(copy, filename(2));
  chmodSync(latest, 0o644);
  rejects(() => openPass({ ...f.options, directory: copy }), 'PASS_UNSAFE_STORAGE');
  chmodSync(latest, 0o600);
  const intermediate = join(copy, filename(1)),
    held = join(f.root, 'held-fixture.sealed');
  renameSync(intermediate, held);
  rejects(() => openPass({ ...f.options, directory: copy }), 'PASS_HISTORY_INCOMPLETE');
  symlinkSync(held, intermediate, 'file');
  rejects(() => openPass({ ...f.options, directory: copy }), 'PASS_STORAGE_UNAVAILABLE');
  assert.equal(f.pass.verify().generation, 2);
  assert.equal(f.pass.verify().ownerId, owner);
});
