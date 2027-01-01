// Run after anonymous npm install @latest and npm audit signatures --json --include-attestations.
// The verified provenance must describe these public bytes and this tag.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [archive, version, commit] = process.argv.slice(2);
const json = file => JSON.parse(readFileSync(file));
const paired = process.argv[5] === 'pass-plugins';
const name = paired ? '@fundlix/pass-plugins' : '@fundlix/dsh-pass';
const registry = 'https://registry.npmjs.org/';
const repository = 'https://github.com/hpoenixf/fundlix-pass';
const ref = 'refs/tags/dsh-v' + version;
const digest = createHash('sha512').update(readFileSync(archive)).digest();
const lock = json('package-lock.json').packages;
const entry = lock['node_modules/' + name];
assert.equal(entry.version, version);
assert.equal(entry.integrity, 'sha512-' + digest.toString('base64'));
if (!paired) assert.equal(lock['node_modules/@fundlix/pass'].version, '0.1.0-alpha.1');

const report = json('signatures.json');
assert.deepEqual(report.invalid, []);
assert.deepEqual(report.missing, []);
const plugin = report.verified.find(item => item.name === name && item.version === version);
assert.equal(plugin?.registry, registry);
const proofs = plugin.attestationBundles.map(({ bundle }) =>
  JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64')));
const proof = proofs.find(item => item.predicateType === 'https://slsa.dev/provenance/v1');
assert.deepEqual(proof?.subject, [{
  name: 'pkg:npm/%40' + name.slice(1) + '@' + version, digest: { sha512: digest.toString('hex') }
}]);
const build = proof.predicate.buildDefinition;
assert.deepEqual(build.externalParameters.workflow, { ref, repository, path: paired ? '.github/workflows/publish-plugins.yml' : '.github/workflows/publish-dsh.yml' });
assert.deepEqual(build.resolvedDependencies, [{ uri: 'git+' + repository + '@' + ref, digest: { gitCommit: commit } }]);
console.log('Verified npm install @latest, signatures and SLSA provenance', version, commit);
