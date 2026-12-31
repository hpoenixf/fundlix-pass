// Compare the candidate with the reviewed checkout before any install.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { validate } from './release.mjs';

const archive = process.argv[2];
import { files, content } from './package-files.mjs';
const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
assert.deepEqual(list.sort(), files.map(file => 'package/' + file).sort());
for (const file of files) {
  const bytes = execFileSync('tar', ['-xOzf', archive, 'package/' + file]);
  assert.ok(bytes.equals(content(file)), 'Unexpected bytes in ' + file);
}
const pkg = JSON.parse(readFileSync('package.json'));
validate(pkg, 'dsh-v' + pkg.version);
const bytes = readFileSync(archive);
console.log(pkg.name + '@' + pkg.version);
console.log('SHA256', createHash('sha256').update(bytes).digest('hex'));
console.log('sha512-' + createHash('sha512').update(bytes).digest('base64'));
