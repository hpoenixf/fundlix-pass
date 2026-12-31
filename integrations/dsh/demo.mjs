import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './fixture.mjs';

const root = mkdtempSync(join(tmpdir(), 'pass-dsh-'));
const { grant } = fixture(root);
const { vault, ownerId, memberId, recordId } = grant;
const config = {
  serverName: 'pass', transport: 'stdio', command: process.execPath,
  args: [import.meta.dirname + '/node_modules/@fundlix/pass/src/mcp/stdio.mjs',
    '--synthetic', '--vault', vault, '--owner', ownerId, '--member', memberId, '--record', recordId],
  failOnStartupError: true, startupTimeoutMs: 15000
};
function save(file, value) {
  writeFileSync(join(root, file), JSON.stringify(value, null, 2), { mode: 0o600 });
}
save('selection.json', grant);
save('mcp.yml', [{ insert: [{ id: 'pass-mcp', name: '@deepseek-ai/dsh-mcp-client', config }] }]);
save('native.yml', [{ insert: [{ id: 'fundlix-pass', name: join(import.meta.dirname, 'index.mjs') }] }]);
save('smoke.yml', [{ insert: [{ id: 'pass-smoke', name: join(import.meta.dirname, 'smoke.mjs') }] }]);
console.log(root);
