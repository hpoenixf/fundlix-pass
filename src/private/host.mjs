import { channel, preflight, sharingAvailable } from './grants.mjs';
import { check } from './vault.mjs';
import { contextText } from './delivery.mjs';
import { msg } from './locale.mjs';

// A code locates a request. It never supplies the authority or the session.
export function dispatch(host, session, action, code, owner) {
  check(sharingAvailable() && ['codex', 'opencode'].includes(host));
  const access = channel(host, session, owner);
  if (action === 'request') {
    check(code === undefined);
    const id = access.request();
    const fingerprint = preflight(id).binding.slice(0, 12);
    return { text: host + ' ' + fingerprint + msg(' · 请在 3 分钟内在独立终端核对并批准。不要在聊天中输入口令。', ' · Verify in a separate terminal within 3 minutes. Never enter secrets in chat.') +
      '\nfundlix-pass-memory share ' + id + '\n' +
      (host === 'codex' ? 'pass read ' + id + ' / pass clear ' + id : 'pass_read / pass_clear'), code: id };
  }
  if (action === 'clear') {
    if (!access.clear(code)) return { text: msg('请求或授权已失效，本会话已清理。', 'Request or grant already inactive. Session cleared.') };
    return { text: msg('已撤销。历史副本仍可能保留。', 'Revoked. Previous copies may remain.') };
  }
  if (action === 'status') {
    try { access.pending(code); return { text: msg('等待终端批准。', 'Awaiting approval.') }; }
    catch { access.approved(code); return { text: msg('已批准一次读取。', 'Approved for one read.') }; }
  }
  check(action === 'read');
  const memory = access.consume(code);
  return { text: contextText(memory) };
}
