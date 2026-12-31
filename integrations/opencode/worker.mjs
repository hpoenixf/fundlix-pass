import { readFileSync } from 'node:fs';
import { dispatch } from '../../src/private/host.mjs';
try {
  const { session, action, code } = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(dispatch('opencode', session, action, code)));
} catch { process.exitCode = 1; }
