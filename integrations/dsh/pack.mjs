// Build the standalone npm tarball from the same private modules used by Pass.
import { mkdtempSync, writeFileSync, rmSync, statSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { files, source, content } from './package-files.mjs';
const dir = mkdtempSync(join(tmpdir(), 'pass-pack-'));
try {
  mkdirSync(join(dir, 'private'));
  for (const file of files) writeFileSync(join(dir, file), content(file), { mode: statSync(source(file)).mode });
  process.stdout.write(execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', resolve(process.argv[2])], { cwd: dir }));
} finally { rmSync(dir, { recursive: true, force: true }); }
