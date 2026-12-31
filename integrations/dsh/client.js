// DSH Web 0.4.0-rc.2 hides command-only transcripts on its welcome screen.
// Use the host's React instance and session dock. No RPC, storage or clipboard.
window.__ModuleLoader__.load({
  id: '@fundlix/dsh-pass',
  factory(require) {
    const { createElement: h, useEffect, useState } = require('react');
    const slot = 'conversation.input.dock';

    function apply(ctx) {
      const listeners = new Set();
      ctx.on('command/executed', (sessionId, name, result) => {
        if (name !== 'pass' || !sessionId || typeof result?.text !== 'string') return;
        for (const receive of listeners) receive(sessionId, result);
      });

      function Feedback({ sessionId }) {
        const [reply, setReply] = useState(null);
        useEffect(() => {
          function receive(id, result) {
            if (id === sessionId) setReply({ id, text: result.text, error: result.kind === 'error' });
          }
          listeners.add(receive);
          return () => { listeners.delete(receive); };
        }, [sessionId]);
        useEffect(() => {
          if (!reply) return;
          const timer = setTimeout(() => setReply(null), 180000);
          return () => clearTimeout(timer);
        }, [reply]);
        // A dock can be reused while React is switching sessions.
        if (!reply || reply.id !== sessionId) return null;
        return h('section', {
          'aria-label': 'Fundlix Pass',
          style: {
            boxSizing: 'border-box', width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))',
            maxWidth: 'var(--dsh-composer-card-max-width, 720px)', margin: '0 auto 8px',
            padding: '10px 14px', borderRadius: 'var(--dsw-radius-md, 12px)',
            background: 'var(--dsw-alias-interactive-bg-hover)', color: 'var(--dsw-alias-label-primary)',
            fontSize: '14px', lineHeight: 1.6
          }
        },
        h('button', {
          type: 'button', onClick: () => setReply(null), 'aria-label': '隐藏 Pass 提示',
          title: '仅隐藏提示。要停止分享，请执行 /pass clear。',
          style: { float: 'right', cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)',
            border: 0, background: 'transparent', fontSize: '13px', padding: '2px 4px' }
        }, '隐藏'),
        h('strong', null, reply.error ? 'Pass · 未完成' : 'Pass'),
        h('div', {
          role: reply.error ? 'alert' : 'status',
          style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text',
            maxHeight: '25vh', overflow: 'auto' }
        }, reply.text));
      }
      ctx.slots.inject(slot, () => ctx.slots.register({
        name: slot, id: 'fundlix-pass.feedback', order: 90
      }, Feedback));
    }
    return { inject: ['slots'], apply };
  }
});
