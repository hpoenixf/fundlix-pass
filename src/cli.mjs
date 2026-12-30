#!/usr/bin/env node
import { canonical, exact, parseJson, publicCode, requireThat } from './core/codec.mjs';
import { initPass, openPass, parseBriefingCopy } from './service/pass.mjs';
import { syntheticPassOptions } from './synthetic.mjs';
import {
  normalizeTaggedConversation,
  normalizeChatGPTConversation,
  prepareConversationExtraction,
  previewConversationExtraction
} from './import/conversation.mjs';

import {
  selectFinancialSummary, readFinancialDocumentState, previewFinancialDocument, prepareFinancialDocumentCreate
} from './import/financial-document.mjs';
import { searchReferences } from './domain/references.mjs';
import { prepareTaskHandoff, verifyTaskHandoff } from './import/task-handoff.mjs';

const MAX_INPUT = 1024 * 1024;
const HELP = `Fundlix Pass (synthetic candidate only)
Usage: fundlix-pass --synthetic --vault NEW_OR_EXISTING_DIR --owner fixture-owner-ID COMMAND
Commands: init create read list update delete export preview-import commit-import receipt verify
Read-only conversation commands: normalize-conversation prepare-extraction preview-extraction
Explicit synthetic memory selection commit: commit-extraction
Explicit selected extraction rollback: rollback-extraction
Explicit local self-report confirmation: review-memory
Read-only selected memory handoff: briefing (JSON or Markdown), verify-briefing (JSON wrapper)
Direct copy: verify-briefing --member ID (raw JSON or generated Markdown on stdin)
Read-only selected task handoff: task-handoff, verify-task-handoff (JSON)
Read-only synthetic document review: preview-financial-document, prepare-financial-create (JSON)
Read-only selected financial fields: financial-summary (JSON)
Read-only selected references: search-references (title/tag filters, JSON)
Local synthetic MCP: fundlix-pass-mcp --synthetic --vault DIR --owner ID --member ID --record UUID
Supply a single bounded JSON document on stdin except verify or the explicit direct-copy form.
No model, network, account, password manager or real personal-data mode.
The CLI uses a public demonstration key: never put real records in it.
`;

async function inputBytes() {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    requireThat(bytes <= MAX_INPUT, 'PASS_LIMIT');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function input() {
  return parseJson(await inputBytes(), MAX_INPUT);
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
  'verify',
  'normalize-conversation',
  'prepare-extraction',
  'preview-extraction',
  'commit-extraction',
  'rollback-extraction',
  'review-memory',
  'briefing',
  'verify-briefing',
  'task-handoff',
  'verify-task-handoff',
  'preview-financial-document',
  'prepare-financial-create',
  'financial-summary',
  'search-references'
]);
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(HELP);
  } else {
    const directBriefing = args.length === 8 && args[5] === 'verify-briefing' &&
      args[6] === '--member' && args[7] && !args[7].startsWith('--');
    requireThat(
      (args.length === 6 || directBriefing) &&
        args[0] === '--synthetic' &&
        args[1] === '--vault' &&
        args[3] === '--owner' &&
        commands.has(args[5]) &&
        args[2] &&
        !args[2].startsWith('--'),
      'PASS_USAGE'
    );
    const command = args[5],
      options = syntheticPassOptions(args[2], args[4]);
    let result;
    if (command === 'init') result = initPass(options, await input());
    else {
      const pass = openPass(options);
      if (command === 'verify') result = pass.verify();
      else {
        const value = directBriefing
          ? { memberId: args[7], briefing: parseBriefingCopy(await inputBytes()) }
          : await input();
        if (command === 'normalize-conversation') {
          const fromChatGPT = value !== null && typeof value === 'object' &&
            Object.hasOwn(value, 'chatgptConversation');
          exact(value, ['members', 'sourceId', 'archiveId',
            fromChatGPT ? 'chatgptConversation' : 'transcript'], 'PASS_CONVERSATION_INVALID');
          const { members, ...source } = value;
          // Validate the explicit owner-bound member selection using the
          // existing read method; do not store any part of the transcript.
          pass.list({ members, kind: 'memory', includeDeleted: false });
          const scope = { mode: options.mode, ownerId: options.ownerId, members };
          result = fromChatGPT
            ? normalizeChatGPTConversation(scope, source)
            : normalizeTaggedConversation(scope, source);
        } else if (command === 'prepare-extraction' || command === 'preview-extraction') {
          exact(
            value,
            [
              'members',
              'archive',
              'selectedMessageIds',
              ...(command === 'preview-extraction' ? ['extraction'] : [])
            ],
            'PASS_EXTRACTION_INVALID'
          );
          const scope = { mode: options.mode, ownerId: options.ownerId, members: value.members };
          // Existing service owns scope and the current-memory read. Preview
          // never invokes a mutation or stores the archive, packet or proposal.
          const current = pass.list({
            members: value.members,
            kind: 'memory',
            includeDeleted: false
          });
          result =
            command === 'prepare-extraction'
              ? prepareConversationExtraction(scope, value.archive, value.selectedMessageIds)
              : previewConversationExtraction(
                  scope,
                  value.archive,
                  value.selectedMessageIds,
                  value.extraction,
                  current
                );
        } else if (command === 'search-references') {
          result = searchReferences(pass, value);
        } else if (command === 'preview-financial-document' || command === 'prepare-financial-create') {
          const preparing = command === 'prepare-financial-create';
          exact(value, ['members', 'document', 'extraction', ...(preparing ? ['approval'] : [])],
            'PASS_SELECTION_REQUIRED');
          const scope = { mode: options.mode, ownerId: options.ownerId, members: value.members };
          const current = readFinancialDocumentState(pass, scope);
          // Reuse the SDK review and generation check. This command never writes;
          // a separate explicit create with operationId remains the only commit.
          result = preparing
            ? prepareFinancialDocumentCreate(scope, value.document, value.extraction, current, value.approval)
            : previewFinancialDocument(scope, value.document, value.extraction, current);
        } else if (command === 'financial-summary') {
          exact(value, ['members', 'recordId', 'memberId', 'expectedSha256', 'fields'],
            'PASS_SELECTION_REQUIRED');
          const { members, ...approval } = value;
          result = selectFinancialSummary(pass,
            { mode: options.mode, ownerId: options.ownerId, members }, approval);
        } else {
          const methods = {
            create: pass.create,
            read: pass.read,
            list: pass.list,
            update: pass.update,
            delete: pass.remove,
            export: pass.exportRecords,
            briefing: pass.startupBriefing,
            'verify-briefing': pass.verifyBriefing,
            'task-handoff': (value) => prepareTaskHandoff(pass, value),
            'verify-task-handoff': (value) => verifyTaskHandoff(pass, value),
            'review-memory': pass.reviewMemory,
            'commit-extraction': pass.commitExtraction,
            'rollback-extraction': pass.rollbackExtraction,
            'preview-import': pass.previewImport,
            'commit-import': pass.commitImport,
            receipt: pass.receipt
          };
          result = methods[command](value);
        }
      }
    }
    process.stdout.write(
      command === 'briefing' && typeof result === 'string' ? result : canonical(result) + '\n'
    );
  }
} catch (error) {
  const code = publicCode(error);
  process.stderr.write(JSON.stringify({ schemaVersion: 'fundlix-pass-error@1', code }) + '\n');
  process.exitCode = code === 'PASS_OUTCOME_UNKNOWN' ? 3 : code === 'PASS_USAGE' ? 2 : 1;
}
