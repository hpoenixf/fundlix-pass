// No package scripts or dependencies execute in the publishing job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { registryChecks, compare } from './dsh/release.mjs';

const name = '@fundlix/pass-plugins';
export function validate(manifest, version, tag) {
  compare(version, version);
  assert.equal(tag, 'dsh-v' + version);
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.deepEqual(manifest.repository, { type: 'git', url: 'git+https://github.com/hpoenixf/fundlix-pass.git' });
  assert.deepEqual(manifest.publishConfig, { access: 'public', tag: 'latest', registry: 'https://registry.npmjs.org/' });
  assert.deepEqual(manifest.bin, { 'fundlix-pass-memory': './src/private/cli.mjs' });
  for (const key of ['private', 'scripts', 'dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']) {
    assert.equal(manifest[key], undefined);
  }
}

if (import.meta.main) {
  const [action, file] = process.argv.slice(2);
  const env = process.env;
  const { version } = JSON.parse(readFileSync(new URL('./dsh/package.json', import.meta.url)));
  assert.equal(env.GITHUB_REPOSITORY, 'hpoenixf/fundlix-pass');
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF_PROTECTED, 'true');
  assert.equal(env.GITHUB_REF, 'refs/tags/dsh-v' + version);
  const { eligible, download } = registryChecks(name);
  if (action === 'consumer') {
    writeFileSync(file, await download(version, env.EXPECTED_SHA), { flag: 'wx' });
  } else {
    assert.ok(['qualify', 'recheck'].includes(action));
    const bytes = readFileSync(file);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (action === 'recheck') assert.equal(sha, env.EXPECTED_SHA);
    const json = path => JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/' + path]));
    validate(json('package.json'), version, env.GITHUB_REF_NAME);
    for (const path of ['codex/package.json', 'codex/.codex-plugin/plugin.json', 'opencode/package.json']) {
      assert.equal(json(path).version, version);
    }
    const publish = await eligible(version, bytes);
    appendFileSync(env.GITHUB_OUTPUT, 'sha=' + sha + '\neligible=' + publish + '\n');
    console.log(name, version, sha, publish ? 'eligible' : 'identical release, no upload');
  }
}
