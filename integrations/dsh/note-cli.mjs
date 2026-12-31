#!/usr/bin/env node
import { readNote, removeNote, saveNote } from './notes.mjs';

const [action, alias] = process.argv.slice(2);
try {
  if (process.argv.length !== 4) throw Error();
  if (action === 'save' || action === 'replace') {
    console.error('Plaintext local preference only. No secrets. Enter one line, then EOF.');
    const chunks = [];
    let size = 0;
    for await (const bytes of process.stdin) {
      size += bytes.length;
      if (size > 2048) throw Error();
      chunks.push(bytes);
    }
    saveNote(alias, Buffer.concat(chunks), action === 'replace');
    console.error('Saved. Review again before sharing.');
  } else if (action === 'show') {
    console.log(readNote(alias).text);
  } else if (action === 'remove') {
    removeNote(alias);
    console.error('Local note removed. Previous copies remain.');
  } else throw Error();
} catch {
  console.error('Cannot complete operation. fundlix-dsh-note save|replace|show|remove <alias>. Check alias, input and permissions.');
  process.exitCode = 1;
}
