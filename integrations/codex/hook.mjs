import { dispatch } from '../../src/private/host.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// exec --json can omit the block reason. Provide the same receipt as a
// user-visible hook message. Never put an approved record in this field.
const receipt = reason => ({ decision: 'block', reason, systemMessage: reason });
const denied = receipt('Pass unavailable. Check the session, approval, expiry and sharing service.');
export function handle(event, run = dispatch) {
  if (event?.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string') return {};
  const match = /^pass (request|status|read|clear)(?: ([a-f0-9]{32}))?$/.exec(event.prompt);
  if (!match) return /^pass (request|read|status|clear)\b/i.test(event.prompt.trimStart()) ? denied : {};
  const [, action, code] = match;
  if (typeof event.turn_id !== 'string' || !event.turn_id || typeof event.session_id !== 'string' || !event.session_id || event.agent_id != null || event.agent_type != null ||
      (action === 'request') !== !code) return denied;
  try {
    const { text } = run('codex', event.session_id, action, code, process.platform === 'darwin' ? process.ppid : undefined);
    if (action !== 'read') return receipt(text);
    // Avoid Codex spilling long hook output to a temporary file.
    if (Buffer.byteLength(text) > 1500) return receipt('Pass record too long for this hook. Approval consumed.');
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } };
  } catch { return denied; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(process.env.FUNDLIX_PASS_PRIVATE === '1' ? handle(event) : {}));
  } catch { process.stdout.write(JSON.stringify(denied)); }
}
