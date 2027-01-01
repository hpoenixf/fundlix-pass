import { dispatch } from '../../src/private/host.mjs';
import { readFileSync } from 'node:fs';
import { codexLimit } from '../../src/private/delivery.mjs';

// exec --json can omit the block reason. Provide the same receipt as a
// user-visible hook message. Never put an approved record in this field.
const receipt = reason => ({ decision: 'block', reason, systemMessage: reason });
const denied = receipt('Pass unavailable. Check the session, approval, expiry and sharing service.');
const syntax = receipt('Use pass request, pass status CODE, pass read CODE or pass clear CODE. CODE is 32 lowercase hex characters.');
export function handle(event, run = dispatch) {
  if (event?.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string') return {};
  const prompt = event.prompt.replace(/[ \t]+$/, '');
  const match = /^pass (request|status|read|clear)(?: ([a-f0-9]{32}))?$/.exec(prompt);
  if (!match) {
    // Pass through ordinary sentences, but keep malformed controls and
    // anything resembling a request code out of the provider turn.
    if (!/^pass\s+(request|read|status|clear)\b/i.test(prompt.trimStart())) return {};
    if (/^pass (request|read|status|clear)(?: [a-z]{1,24}){2,}[.!?]?$/i.test(prompt)) return {};
    return syntax;
  }
  const [, action, code] = match;
  if ((action === 'request') !== !code) return syntax;
  if (typeof event.turn_id !== 'string' || !event.turn_id || typeof event.session_id !== 'string' || !event.session_id || event.agent_id != null || event.agent_type != null) return denied;
  try {
    const { text } = run('codex', event.session_id, action, code, process.platform === 'darwin' ? process.ppid : undefined);
    if (action !== 'read') return receipt(text);
    // Avoid Codex spilling long hook output to a temporary file.
    if (Buffer.byteLength(text) > codexLimit) return receipt('Pass record too long for this hook. Approval consumed.');
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } };
  } catch { return denied; }
}

if (import.meta.main) {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(process.env.FUNDLIX_PASS_PRIVATE === '1' ? handle(event) : {}));
  } catch { process.stdout.write(JSON.stringify(denied)); }
}
