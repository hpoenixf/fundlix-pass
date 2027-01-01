// Build the complete install tree, with no checkout, alpha SDK or lifecycle scripts at runtime.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const npm = process.argv[3] === '--npm';
if (!process.argv[2] || process.argv.length !== (npm ? 4 : 3)) {
  throw Error('Usage: node integrations/host-release.mjs NEW_DIRECTORY [--npm]');
}
const { version, engines } = JSON.parse(readFileSync(new URL('./dsh/package.json', import.meta.url)));
const here = import.meta.dirname;
const out = resolve(process.argv[2]);
execFileSync(process.execPath, [join(here, 'build-hosts.mjs'), out]);
function write(path, data) {
  writeFileSync(join(out, path), JSON.stringify(data, null, 2) + '\n');
}
for (const path of ['codex/package.json', 'codex/.codex-plugin/plugin.json', 'opencode/package.json']) {
  write(path, { ...JSON.parse(readFileSync(join(out, path))), version });
}
write('package.json', {
  name: '@fundlix/pass-plugins', version, type: 'module', license: pkg.license,
  description: 'Terminal-approved single-record memory for Codex CLI and OpenCode',
  keywords: ['codex-cli', 'opencode', 'agent-memory', 'local-first', 'encrypted-storage'],
  repository: pkg.repository, engines: { node: engines.node }, ...(!npm && { private: true }),
  bin: { 'fundlix-pass-memory': './src/private/cli.mjs' },
  files: ['.agents', 'codex', 'opencode', 'src/private'],
  ...(npm && { publishConfig: { access: 'public', tag: 'latest', registry: 'https://registry.npmjs.org/' } })
});
mkdirSync(join(out, 'src/private'), { recursive: true });
for (const name of ['cli.mjs','manage.mjs','setup.mjs','terminal.mjs','delivery.mjs','locale.mjs','vault.mjs','grants.mjs','platform.mjs','mac-storage.py']) {
  const path = 'src/private/' + name;
  copyFileSync(join(here, '..', path), join(out, path));
}
copyFileSync(join(here, '../native/PassAgent.swift'), join(out, 'src/private/PassAgent.swift'));
chmodSync(join(out, 'src/private/cli.mjs'), 0o755);
copyFileSync(join(here, '../LICENSE'), join(out, 'LICENSE'));
copyFileSync(join(here, '../docs/private-hosts.md'), join(out, 'README.md'));
