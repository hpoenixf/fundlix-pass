#!/usr/bin/env node
import { canonical, parseJson, publicCode, requireThat } from './core/codec.mjs';
import { initPass, openPass } from './service/pass.mjs';
import { publicFixtureKeyProvider } from './security/sealed.mjs';

const MAX_INPUT = 1024 * 1024;
const HELP = `Fundlix Pass (synthetic candidate only)
Usage: fundlix-pass --synthetic --vault NEW_OR_EXISTING_DIR --owner fixture-owner-ID COMMAND
Commands: init create read list update delete export preview-import commit-import receipt verify
Supply a single bounded JSON document on stdin for every command except verify.
No model, network, account, password manager or real personal-data mode.
The CLI uses a public demonstration key: never put real records in it.
`;

async function input() {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    requireThat(bytes <= MAX_INPUT, 'PASS_LIMIT');
    chunks.push(chunk);
  }
  return parseJson(Buffer.concat(chunks), MAX_INPUT);
}
const commands = new Set([
  'init',
  'create',
  'read',
  'list',
  'update',
  'delete',
  'export',
  'preview-import',
  'commit-import',
  'receipt',
  'verify'
]);
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(HELP);
  } else {
    requireThat(
      args.length === 6 &&
        args[0] === '--synthetic' &&
        args[1] === '--vault' &&
        args[3] === '--owner' &&
        commands.has(args[5]) &&
        args[2] &&
        !args[2].startsWith('--'),
      'PASS_USAGE'
    );
    const command = args[5],
      options = {
        mode: 'synthetic',
        directory: args[2],
        ownerId: args[4],
        keyId: 'fixture-key-cli',
        keyProvider: publicFixtureKeyProvider
      };
    let result;
    if (command === 'init') result = initPass(options, await input());
    else {
      const pass = openPass(options);
      if (command === 'verify') result = pass.verify();
      else {
        const value = await input();
        const methods = {
          create: pass.create,
          read: pass.read,
          list: pass.list,
          update: pass.update,
          delete: pass.remove,
          export: pass.exportRecords,
          'preview-import': pass.previewImport,
          'commit-import': pass.commitImport,
          receipt: pass.receipt
        };
        result = methods[command](value);
      }
    }
    process.stdout.write(canonical(result) + '\n');
  }
} catch (error) {
  const code = publicCode(error);
  process.stderr.write(JSON.stringify({ schemaVersion: 'fundlix-pass-error@1', code }) + '\n');
  process.exitCode = code === 'PASS_OUTCOME_UNKNOWN' ? 3 : code === 'PASS_USAGE' ? 2 : 1;
}
