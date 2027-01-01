// DSH Web 0.4.0-rc.2 hides command-only transcripts on its welcome screen.
// Use the host's React instance and session dock. No RPC, storage or clipboard.
window.__ModuleLoader__.load({
  id: '@fundlix/dsh-pass',
  factory(require) {
    const { createElement: h, useEffect, useState } = require('react');
    const slot = 'conversation.input.dock';

    function apply(ctx) {
      const listeners = new Set();
      const recent = new Map();
      function forget(id) {
        clearTimeout(recent.get(id)?.timer);
        recent.delete(id);
      }
      ctx.effect?.(() => () => {
        for (const id of recent.keys()) forget(id);
        listeners.clear();
      });
      ctx.on('command/executed', (sessionId, name, result) => {
        if (name !== 'pass' || !sessionId || typeof result?.text !== 'string') return;
        forget(sessionId);
        if (recent.size >= 16) forget(recent.keys().next().value);
        const reply = { id: sessionId, text: result.text, error: result.kind === 'error', at: Date.now() };
        recent.set(sessionId, { reply, timer: setTimeout(() => forget(sessionId), 5000) });
        for (const receive of listeners) receive(reply);
      });

      function Feedback({ sessionId }) {
        const [reply, setReply] = useState(null);
        useEffect(() => {
          function receive(value) {
            if (value.id === sessionId) setReply(value);
          }
          setReply(recent.get(sessionId)?.reply ?? null);
          listeners.add(receive);
          return () => { listeners.delete(receive); };
        }, [sessionId]);
        useEffect(() => {
          if (!reply) return;
          const timer = setTimeout(() => setReply(null), Math.max(0, reply.at + 180000 - Date.now()));
          return () => clearTimeout(timer);
        }, [reply]);
        // A dock can be reused while React is switching sessions.
        if (!reply || reply.id !== sessionId) return null;
        const zh = /\p{Script=Han}/u.test(reply.text) ||
          (!/[a-z]/i.test(reply.text) && navigator.language.toLowerCase().startsWith('zh'));
        return h('section', {
          'aria-label': 'Fundlix Pass',
          style: {
            boxSizing: 'border-box', width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))',
            maxWidth: 'var(--dsh-composer-card-max-width, 720px)', margin: '0 auto 8px',
            padding: '10px 14px', borderRadius: 'var(--dsw-radius-md, 12px)',
            background: 'var(--dsw-alias-interactive-bg-hover, Canvas)', color: 'var(--dsw-alias-label-primary, CanvasText)',
            fontSize: '14px', lineHeight: 1.6
          }
        },
        h('header', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
        h('strong', null, reply.error ? (zh ? 'Pass · 未完成' : 'Pass · Incomplete') : 'Pass'),
        h('button', {
          type: 'button', onClick: () => { forget(sessionId); setReply(null); }, 'aria-label': zh ? '隐藏 Pass 提示' : 'Hide Pass message',
          title: zh ? '仅隐藏提示。要停止分享，请执行 /pass clear。' : 'Hide only. Use /pass clear to stop sharing.',
          style: { cursor: 'pointer', color: 'var(--dsw-alias-label-secondary, CanvasText)',
            border: 0, background: 'transparent', fontSize: '13px', padding: '2px 4px' }
        }, zh ? '隐藏' : 'Hide')),
        h('div', {
          role: reply.error ? 'alert' : 'status',
          style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text',
            maxHeight: '25vh', overflow: 'auto' }
        }, reply.text),
        h('small', { style: { display: 'block', marginTop: '4px' } },
          zh ? '隐藏仅关闭提示。停止分享请执行 /pass clear。' : 'Hide dismisses this message. Use /pass clear to stop sharing.'));
      }
      ctx.slots.inject(slot, () => ctx.slots.register({
        name: slot, id: 'fundlix-pass.feedback', order: 90
      }, Feedback));
    }
    return { inject: ['slots'], apply };
  }
});
