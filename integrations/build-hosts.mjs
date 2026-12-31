// Create a local marketplace and OpenCode plugin from the same reviewed core.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const source = dirname(fileURLToPath(import.meta.url));
assert(process.argv.length === 3);
const out = resolve(process.argv[2]);
mkdirSync(out, { mode: 0o700 });
function write(file, value) {
  const path = join(out, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
const version = '0.1.0-alpha.1';
for (const host of ['codex', 'opencode']) {
  for (const file of ['host', 'grants', 'vault', 'locale']) {
    write(host + '/private/' + file + '.mjs', readFileSync(join(source, '../src/private', file + '.mjs'), 'utf8'));
  }
  for (const file of host === 'codex' ? ['hook'] : ['index', 'worker']) {
    const path = host + '/' + file + '.mjs';
    write(path, readFileSync(join(source, path), 'utf8').replaceAll('../../src/private/', './private/'));
  }
  write(host + '/LICENSE', readFileSync(join(source, '../LICENSE'), 'utf8'));
  write(host + '/package.json', {
    name: '@fundlix/' + host + '-pass', version, type: 'module', license: 'MIT', private: true,
    ...(host === 'opencode' ? { main: './index.mjs', exports: './index.mjs' } : {})
  });
}
write('.agents/plugins/marketplace.json', { name: 'fundlix', plugins: [{
  name: 'pass', source: { source: 'local', path: './codex' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity'
}] });
write('codex/.codex-plugin/plugin.json', { name: 'pass', version, description: 'Explicit, terminal-approved Linux memory', hooks: './hooks/hooks.json' });
write('codex/hooks/hooks.json', { hooks: { UserPromptSubmit: [{ hooks: [{
  type: 'command', command: 'if [ "$FUNDLIX_PASS_PRIVATE" = 1 ]; then exec "$FUNDLIX_PASS_NODE" "$PLUGIN_ROOT/hook.mjs"; fi', timeout: 15
}] }] } });
