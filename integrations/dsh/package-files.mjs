import { readFileSync } from 'node:fs';
export const files = ['LICENSE', 'README.md', 'client.js', 'cordis.patch.yml', 'demo.mjs', 'fixture.mjs', 'index.mjs', 'local.mjs', 'note-cli.mjs', 'notes.mjs', 'vault.mjs', 'memory-cli.mjs', 'private-session.mjs', 'package.json', 'private/manage.mjs', 'private/vault.mjs', 'private/grants.mjs', 'private/terminal.mjs', 'private/locale.mjs'];
const source = file => file.startsWith('private/') ? '../../src/' + file : file;
export const content = file => Buffer.from(readFileSync(source(file), 'utf8').replaceAll('../../src/private/', './private/'));
