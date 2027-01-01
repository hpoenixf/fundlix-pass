#!/usr/bin/env node
// Create a local marketplace and OpenCode plugin from the same reviewed core.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };
const source = dirname(fileURLToPath(import.meta.url));
if (process.argv.length !== 3 || !process.argv[2] || process.argv[2].startsWith('-')) {
  console.error('Usage: fundlix-pass-plugins NEW_DIRECTORY');
  process.exit(['--help', '-h'].includes(process.argv[2]) ? 0 : 1);
}
const out = resolve(process.argv[2]);
mkdirSync(out, { mode: 0o700 });
function write(file, value) {
  const path = join(out, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
const { version } = pkg;
for (const host of ['codex', 'opencode']) {
  for (const file of ['host.mjs', 'grants.mjs', 'vault.mjs', 'delivery.mjs', 'locale.mjs', 'platform.mjs', 'mac-storage.py']) {
    write(host + '/private/' + file, readFileSync(join(source, '../src/private', file)));
  }
  for (const file of host === 'codex' ? ['hook'] : ['index', 'v2', 'tui', 'worker']) {
    const path = host + '/' + file + '.mjs';
    write(path, readFileSync(join(source, path), 'utf8').replaceAll('../../src/private/', './private/'));
  }
  write(host + '/LICENSE', readFileSync(join(source, '../LICENSE'), 'utf8'));
  write(host + '/package.json', {
    name: '@fundlix/' + host + '-pass', version, type: 'module', license: 'MIT', private: true,
    ...(host === 'opencode' ? { main: './index.mjs', exports: './index.mjs' } : {})
  });
}
// OpenCode 2 resolves a directory's server entry. Keep index.mjs for v1.
write('opencode/server.js', "export { default } from './v2.mjs';\n");
write('opencode/tui.js', "export { default } from './tui.mjs';\n");
write('.agents/plugins/marketplace.json', { name: 'fundlix', plugins: [{
  name: 'pass', source: { source: 'local', path: './codex' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity'
}] });
write('codex/.codex-plugin/plugin.json', { name: 'pass', version, description: 'Explicit, terminal-approved memory', hooks: './hooks/hooks.json' });
const missingNode = 'Pass cannot start. Set FUNDLIX_PASS_NODE to an absolute Node.js path or unset FUNDLIX_PASS_PRIVATE and restart Codex.';
const hookCommand = `if [ "$FUNDLIX_PASS_PRIVATE" = 1 ]; then
  case "$FUNDLIX_PASS_NODE" in
    /*) if [ -f "$FUNDLIX_PASS_NODE" ] && [ -x "$FUNDLIX_PASS_NODE" ]; then exec "$FUNDLIX_PASS_NODE" "$PLUGIN_ROOT/hook.mjs"; fi ;;
  esac
  printf '%s\n' '${JSON.stringify({ decision: 'block', reason: missingNode, systemMessage: missingNode })}'
fi`;
write('codex/hooks/hooks.json', { hooks: { UserPromptSubmit: [{ hooks: [{
  type: 'command', command: hookCommand, timeout: 15
}] }] } });
