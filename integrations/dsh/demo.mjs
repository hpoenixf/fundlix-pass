#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './fixture.mjs';

if (process.argv.length !== 2) throw Error('This synthetic demo takes no arguments.');
const mcp = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.resolve('@fundlix/pass')));
const root = mkdtempSync(join(tmpdir(), 'pass-dsh-'));
const { grant } = fixture(root);
const { vault, ownerId, memberId, recordId } = grant;
const config = {
  serverName: 'pass', transport: 'stdio', command: process.execPath,
  args: [mcp,
    '--synthetic', '--vault', vault, '--owner', ownerId, '--member', memberId, '--record', recordId],
  failOnStartupError: true, startupTimeoutMs: 15000
};
function save(file, value) {
  writeFileSync(join(root, file), JSON.stringify(value, null, 2), { mode: 0o600 });
}
save('selection.json', grant);
save('mcp.yml', [{ insert: [{ id: 'pass-mcp', name: '@deepseek-ai/dsh-mcp-client', config }] }]);
save('native.yml', [{ insert: [{ id: 'fundlix-pass', name: join(import.meta.dirname, 'index.mjs') }] }]);
console.log(root);
