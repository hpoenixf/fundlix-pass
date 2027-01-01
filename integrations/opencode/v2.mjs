import Pass from './index.mjs';
import { msg } from '../../src/private/locale.mjs';

const matches = (call, source) => source?.type === 'tool' &&
  source.messageID === call.messageID && source.id === call.id;

// Promise plugins cannot pass a signal into a native tool. Release our local
// operation on interruption even if OpenCode still has an unanswered form.
async function untilCancelled(promise, signal) {
  let cancel;
  const cancelled = new Promise((_, reject) => {
    cancel = () => reject(Error());
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  try { return await Promise.race([promise, cancelled]); }
  finally { signal.removeEventListener('abort', cancel); }
}

export default {
  id: 'fundlix-pass',
  async setup(ctx) {
    const pending = new Map();
    const stop = new AbortController();
    const get = async ({ path: { id }, signal }) => {
      const item = pending.get(id);
      if (!item || item.signal.aborted) throw Error();
      const data = await untilCancelled(ctx.session.get({ sessionID: id }), AbortSignal.any([signal, item.signal]));
      if (!data?.time || data.time.archived != null || data.fork != null) throw Error();
      return { data };
    };
    const pass = await Pass({ client: { session: { get } } });
    if (!pass.tool) return;

    // 2.0.6 has no plugin permission.ask. Its built-in question runs the native
    // permission check before opening a form. Scope the hook to this exact call.
    await ctx.permission.hook('evaluate', event => {
      const item = pending.get(event.sessionID);
      if (!item?.asking || event.action !== 'question' || !matches(item.call, event.source) ||
          !['allow', 'ask'].includes(event.effect)) return;
      event.effect = 'ask';
      event.message = msg('Pass 请求单次读取。请先核对终端批准状态。',
        'Pass requests one read. Check terminal approval first.');
      item.evaluated = true;
    });

    async function listen() {
      for await (const { type, data } of ctx.event.subscribe({ signal: stop.signal })) {
        const id = data?.sessionID;
        const item = pending.get(id);
        if (type === 'session.deleted') {
          item?.abort.abort();
          void pass.event({ event: { type, properties: { info: { id } } } });
          continue;
        }
        if (!item) continue;
        if (type === 'session.execution.interrupted' || type === 'session.idle' ||
            (type === 'session.status' && data.status?.type === 'idle')) item.abort.abort();
        if (type === 'permission.asked' && item.evaluated && data.action === 'question' &&
            matches(item.call, data.source) && data.id && !item.request) item.request = data.id;
        if (type === 'permission.replied' && item.request && data.requestID === item.request) {
          item.once = data.reply === 'once';
          if (data.reply === 'reject') item.abort.abort();
        }
      }
    }
    let cleanup;
    function dispose() {
      stop.abort();
      return cleanup ??= pass.event({ event: { type: 'server.instance.disposed' } });
    }
    listen().then(dispose, dispose);

    async function confirm(question, item) {
      const { call, signal } = item;
      if (!question || !call.id || !call.messageID || signal.aborted) throw Error();
      item.asking = true;
      const allow = msg('仅允许一次', 'Allow once');
      const result = await untilCancelled(question.execute({ questions: [{
        header: 'Pass · pass_read',
        question: msg('若终端授权有效，允许将选中的记忆交给当前会话和模型吗？',
          'If terminal approval is active, send the selected Pass memory to this session and its model?'),
        options: [
          { label: msg('拒绝', 'Deny'), description: msg('不读取记忆', 'Do not read') },
          { label: allow, description: msg('仅交付一次，历史记录可能保留副本', 'Read once. History may retain a copy.') }
        ]
      }] }, call), signal);
      const answers = result?.output?.answers;
      if (!item.once || !Array.isArray(answers) || answers.length !== 1 || !Array.isArray(answers[0]) ||
          answers[0].length !== 1 || answers[0][0] !== allow) throw Error();
      const { data } = await get({ path: { id: call.sessionID }, signal: AbortSignal.timeout(5000) });
      if (data.id !== call.sessionID || data.parentID != null) throw Error();
    }

    await ctx.tool.transform(editor => {
      const question = editor.get('question');
      for (const [name, tool] of Object.entries(pass.tool)) editor.add({
        name, description: tool.description, options: { codemode: false },
        input: { type: 'object', properties: {}, additionalProperties: false },
        async execute(input, call) {
          const abort = new AbortController();
          const item = { call, abort, signal: AbortSignal.any([abort.signal, stop.signal]) };
          const sessionID = call.sessionID;
          if (name === 'pass_clear' && pending.get(sessionID)?.asking) pending.get(sessionID).abort.abort();
          if (name === 'pass_request' || name === 'pass_read') {
            if (pending.has(sessionID)) return { content: msg('Pass 暂不可用。', 'Pass unavailable.') };
            pending.set(sessionID, item);
          }
          try {
            const content = await tool.execute(input, {
              sessionID, abort: item.signal, ask: () => confirm(question, item)
            });
            return { content };
          } finally {
            if (pending.get(sessionID) === item) pending.delete(sessionID);
          }
        }
      });
    });
    return dispose;
  }
};
