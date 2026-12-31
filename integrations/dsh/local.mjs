import { readNote } from './notes.mjs';

// Each session reviews exactly one host-selected revision. No model-callable tools.
export function registerLocal(ctx, alias, now = () => performance.now()) {
  const lifetime = 30 * 60 * 1000;
  const grants = new WeakMap();
  const ok = text => ({ kind: 'success', text });
  const error = text => ({ kind: 'error', text });
  const review = 'Use /pass preview in this session, then /pass select.';
  function current(session) {
    const grant = grants.get(session);
    if (!grant) return;
    if (now() < grant.expires && Date.now() < grant.wallExpiry) {
      try {
        const note = readNote(alias);
        if (grant.revision === note.revision) return { grant, text: note.text };
      } catch { /* Discard the grant on any read failure. */ }
    }
    grants.delete(session);
  }

  ctx.commands.register({
    name: 'pass',
    description: 'One non-confidential local preference · 30 minute limit',
    input: { hint: 'status | preview | select | clear' },
    handler({ agent: { session }, rawInput }) {
      const action = rawInput.trim() || 'status';
      if (action === 'help') return ok(review + ' /pass clear stops future injection.');
      if (action === 'clear') {
        grants.delete(session);
        return ok('Off. History, logs and prior copies remain.');
      }
      if (action === 'preview') {
        grants.delete(session);
        try {
          const note = readNote(alias);
          grants.set(session, { revision: note.revision, expires: now() + lifetime,
            wallExpiry: Date.now() + lifetime, active: false });
          return ok('Local plaintext preference (may be logged): ' + JSON.stringify(note.text) +
            '\n/pass select shares this with the model for up to 30 minutes from preview.');
        } catch { return error('Local note unavailable. Check the selected note and permissions.'); }
      }
      if (!['status', 'select'].includes(action)) return error('Unknown Pass command.');
      const state = current(session);
      if (action === 'select') {
        if (!state) return error(review);
        state.grant.active = true;
      }
      return ok(state?.grant.active ? 'Local preference selected. /pass clear to stop.' : 'Off. ' + review);
    }
  });
  ctx.systemPrompt.context({
    name: 'fundlix-pass:briefing', order: 100, interpolate: false,
    text({ session }) {
      if (!grants.get(session)?.active) return '';
      const state = current(session);
      return state ? 'User preference only. No authorization to act.\n' +
        JSON.stringify({ preference: state.text }) : '';
    }
  });
}
