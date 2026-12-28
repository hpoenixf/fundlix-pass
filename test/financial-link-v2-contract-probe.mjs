// Current v1 counterexample for design review #54; intentionally outside the
// ordinary test/*.test.mjs gate. Invented fixtures only; no real PDF or key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, cpSync, chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest, sha256 } from '../src/core/codec.mjs';
import { initPass, openPass } from '../src/service/pass.mjs';
import { createProtectedFixtureEnvelope, createProtectedFixtureSession } from '../src/security/protected-fixture-provider.mjs';
import { seal, unseal } from '../src/security/sealed.mjs';
import { archiveOriginalFixture, recoverOriginalFixtureReceipt, readOriginalFixture } from '../src/import/financial-original-fixture.mjs';
import { previewOriginalFixtureLink, prepareConfirmedOriginalFixtureLink, verifyOriginalFixtureLink } from '../src/import/financial-fixture-link.mjs';
import { workspace, owner, member } from './fixtures.mjs';

test('v1 cannot recover a lost link packet or admit an authenticated extra archive generation', t => {
  const root = workspace(t);
  const binding = { mode: 'synthetic', ownerId: owner, keyId: 'fixture-key-link-contract' };
  const material = randomBytes(32);
  const session = createProtectedFixtureSession(binding, createProtectedFixtureEnvelope(binding, material));
  t.after(() => { session.lock(); material.fill(0); });
  session.unlock(material);
  const common = { ...binding, keyProvider: session.keyProvider };
  const vault = { ...common, directory: join(root, 'vault') };
  const archive = { ...common, memberId: member, directory: join(root, 'archive') };
  initPass(vault, { members: [member] });
  const pass = openPass(vault), scope = { mode: 'synthetic', ownerId: owner, members: [member] };

  // Intentionally invented framing bytes, not a claim of PDF parsing.
  const bytes = Buffer.from('%PDF-1.4\nfixture: independent framing proof\n%%EOF\n');
  const pages = [{ page: 1, lines: ['fixture: contribution CNY 12.34'] }];
  const document = { schemaVersion: 'fundlix-pass-fixture-document@1', mode: 'synthetic',
    ownerId: owner, sourceType: 'investment-statement', asOf: '2026-01-31', pages, contentSha256: digest(pages) };
  const locator = { schemaVersion: 'fundlix-pass-original-fixture-locator@1', mode: 'synthetic',
    ownerId: owner, memberId: member, sourceType: document.sourceType, mediaType: 'application/pdf',
    contentSha256: sha256(bytes), byteLength: bytes.length };
  const candidateId = 'fixture-candidate-contribution';
  const extraction = { schemaVersion: 'fundlix-pass-financial-extraction@1', contentSha256: document.contentSha256,
    rows: [{ candidateId, memberId: member, page: 1, line: 1, certainty: 'stated',
      type: 'contribution', value: { currency: 'CNY', amountMinor: '1234', occurredOn: '2026-01-05' } }] };
  const originalReceipt = archiveOriginalFixture(archive, { operation: 'archive-original', locator }, bytes);
  const args = [pass, archive, scope, document, extraction, locator, candidateId];
  const preview = previewOriginalFixtureLink(...args);
  const { packet, request } = prepareConfirmedOriginalFixtureLink(...args, { reviewSha256: preview.reviewSha256 });
  const receipt = pass.create(request);
  assert.equal(verifyOriginalFixtureLink(pass, archive, { operation: 'verify-link', packet }).status,
    'confirmed-fixture-link');

  const cold = openPass(vault), before = cold.verify();
  const vaultNames = readdirSync(vault.directory).sort();
  const vaultBytes = vaultNames.map(name => readFileSync(join(vault.directory, name)));
  assert.deepEqual(cold.receipt({ operationId: packet.reviewSha256 }), receipt);
  assert.equal(Object.hasOwn(receipt, 'packet'), false);
  assert.equal(Object.hasOwn(receipt, 'locator'), false);
  assert.throws(() => verifyOriginalFixtureLink(cold, archive, { operation: 'verify-link', packet: null }),
    { code: 'PASS_SELECTION_REQUIRED' });
  assert.throws(() => cold.create({ operationId: 'wrong-locator-field', expectedGeneration: before.generation,
    input: { ...packet.input, locator } }), { code: 'PASS_INVALID_RECORD' });

  const originalFile = join(archive.directory, 'generation-000000.sealed');
  const originalCiphertext = readFileSync(originalFile);
  const originalState = unseal(originalCiphertext, common);
  const copiedArchive = join(root, 'archive-probe');
  mkdirSync(copiedArchive, { mode: 0o700 });
  cpSync(archive.directory, copiedArchive, { recursive: true, preserveTimestamps: true });
  chmodSync(copiedArchive, 0o700);
  // Purposeful authenticated malformed extra generation in our copy only.
  const attempted = { ...originalState, generation: 1, previousFileSha256: sha256(originalCiphertext),
    confirmedLink: packet };
  writeFileSync(join(copiedArchive, 'generation-000001.sealed'), seal(attempted, common),
    { mode: 0o600, flag: 'wx' });
  assert.throws(() => recoverOriginalFixtureReceipt({ ...archive, directory: copiedArchive },
    { operation: 'recover-receipt', locator }), { code: 'PASS_INTEGRITY' });

  assert.deepEqual(recoverOriginalFixtureReceipt(archive, { operation: 'recover-receipt', locator }), originalReceipt);
  assert.deepEqual(readOriginalFixture(archive, { operation: 'read-original', locator }), bytes);
  assert.deepEqual(readdirSync(archive.directory), ['generation-000000.sealed']);
  assert.deepEqual(readFileSync(originalFile), originalCiphertext);
  assert.deepEqual(cold.verify(), before);
  assert.deepEqual(readdirSync(vault.directory).sort(), vaultNames);
  vaultNames.forEach((name, index) =>
    assert.deepEqual(readFileSync(join(vault.directory, name)), vaultBytes[index]));
});
