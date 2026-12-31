import { dispatch } from '../../src/private/host.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const denied = { decision: 'block', reason: 'Pass unavailable. Check the session, approval, expiry and Linux keyring.' };
export function handle(event, run = dispatch) {
  if (event?.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string') return {};
  const match = /^pass (request|status|read|clear)(?: ([a-f0-9]{32}))?$/.exec(event.prompt);
  if (!match) return {};
  const [, action, code] = match;
  if (!event.turn_id || !event.session_id || event.agent_id != null || event.agent_type != null ||
      (action === 'request') !== !code) return denied;
  try {
    const { text } = run('codex', event.session_id, action, code);
    if (action !== 'read') return { decision: 'block', reason: text };
    // Avoid Codex spilling long hook output to a temporary file.
    if (Buffer.byteLength(text) > 1500) return { decision: 'block', reason: 'Pass record too long for this hook. Approval consumed.' };
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } };
  } catch { return denied; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(process.env.FUNDLIX_PASS_PRIVATE === '1' ? handle(event) : {}));
  } catch { process.stdout.write(JSON.stringify(denied)); }
}
