// Compare the candidate with the reviewed checkout before any install.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const archive = process.argv[2];
const files = ['LICENSE', 'README.md', 'cordis.patch.yml', 'demo.mjs', 'fixture.mjs', 'index.mjs', 'local.mjs', 'note-cli.mjs', 'notes.mjs', 'vault.mjs', 'memory-cli.mjs', 'private-session.mjs', 'package.json'];
const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
assert.deepEqual(list.sort(), files.map(file => 'package/' + file).sort());
for (const file of files) {
  const bytes = execFileSync('tar', ['-xOzf', archive, 'package/' + file]);
  assert.ok(bytes.equals(readFileSync(file)), 'Unexpected bytes in ' + file);
}
const pkg = JSON.parse(readFileSync('package.json'));
assert.equal(pkg.name, '@fundlix/dsh-pass');
assert.match(pkg.version, /^0\.1\.0-alpha\.[1-9]\d*$/);
assert.deepEqual(pkg.dependencies, { '@fundlix/pass': '0.1.0-alpha.1' });
assert.deepEqual(pkg.publishConfig, {
  access: 'public', tag: 'next', registry: 'https://registry.npmjs.org/'
});
assert.deepEqual(Object.keys(pkg.scripts), ['test']);
const bytes = readFileSync(archive);
console.log(pkg.name + '@' + pkg.version);
console.log('SHA256', createHash('sha256').update(bytes).digest('hex'));
console.log('sha512-' + createHash('sha512').update(bytes).digest('base64'));
