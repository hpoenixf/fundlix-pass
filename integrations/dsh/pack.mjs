// Build the standalone npm tarball from the same private modules used by Pass.
import { mkdtempSync, writeFileSync, rmSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { files, content } from './package-files.mjs';
const dir = mkdtempSync(join(tmpdir(), 'pass-pack-'));
try {
  mkdirSync(join(dir, 'private'));
  // Only normalize the public package payload in this private staging directory.
  for (const file of files) {
    const staged = join(dir, file);
    writeFileSync(staged, content(file));
    chmodSync(staged, ['memory-cli.mjs', 'note-cli.mjs', 'demo.mjs'].includes(file) ? 0o755 : 0o644);
  }
  process.stdout.write(execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', resolve(process.argv[2])], { cwd: dir }));
} finally { rmSync(dir, { recursive: true, force: true }); }
