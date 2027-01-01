import { supportedNode } from './platform.mjs';
import { setup, toolchain, toolsHint, hasSource, pluginHint } from './setup.mjs';
import { contextText, codexLimit } from './delivery.mjs';
import { msg as translate } from './locale.mjs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { accessSync, constants, statSync, lstatSync } from 'node:fs';
import { localAPFS, macPreview, check, commit, decode, encode, ensureNewVault, grantFor, Guidance, readBytes, token,
  transaction, readTransaction, validateText, backupNew } from './vault.mjs';
import { serve, sharingAvailable, pendingCodex, preflight, approve, keyctl, lock, revoke } from './grants.mjs';

export function run(command, version) {
  const [action, argument, last] = process.argv.slice(2);
  const interactive = action === 'share' && process.argv.length === 4;
  const id = interactive ? undefined : argument;
  const code = interactive ? argument : last;
  function line(prompt) {
    const script = fileURLToPath(new URL('./terminal.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script, prompt], {
      stdio: ['inherit', 'pipe', 'inherit'], timeout: 125000, maxBuffer: 16384
    });
    check(result.status === 0 && result.stdout.length, msg('输入已取消或无效。限单行 8192 字节，未写入。', 'Cancelled or invalid input. One line up to 8192 bytes. Nothing written.'));
    try {
      const value = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(result.stdout);
      return validateText(value);
    } catch { throw new Guidance(msg('请输入有效的单行文字，未写入。', 'Enter valid single-line text. Nothing written.')); }
    finally { result.stdout.fill(0); }
  }
  function selectRecord(records) {
    if (id) {
      const hits = [...records.keys()].filter(k => k.startsWith(id));
      check(hits.length === 1, msg('记录 ID 不存在或不唯一，请输入更长的前缀。', 'Unknown or ambiguous record ID. Use a longer prefix.'));
      return hits[0];
    }
    check(records.size, msg('库中还没有记录。', 'Vault is empty.'));
    const options = [...records];
    options.forEach(([, text], i) => console.log(String(i + 1), Array.from(text.split('\n')[0]).slice(0, 32).join('')));
    const choice = ask(msg('选择记录序号:', 'Choose record number:'), true).toString();
    check(/^[1-9][0-9]{0,2}$/.test(choice) && Number(choice) <= options.length, msg('无效序号，已取消。', 'Invalid selection. Cancelled.'));
    return options[Number(choice) - 1][0];
  }
  const msg = (zh, en) => translate(zh, en).replaceAll('fundlix-pass-memory', command);
  const usage = [
    command + ' ' + version + (macPreview ? msg(' · macOS 本机库预览', ' · macOS vault preview') : msg(' · Linux 本机加密记忆', ' · Linux local encrypted memory')),
    msg('首次使用   doctor → init → add → list → backup FILE → verify-backup FILE', 'Start   doctor → init → add → list → backup FILE → verify-backup FILE'),
    msg('查阅编辑   search | show ID | replace ID | remove ID', 'Edit   search | show ID | replace ID | remove ID'),
    msg('口令恢复   rotate | restore FILE（只恢复到空环境）', 'Recovery   rotate | restore FILE (empty vault only)'),
    ...(macPreview ? [msg('仅测试虚构数据。输入和确认都不回显。', 'Fixtures only. Inputs and confirmations are hidden.'), hasSource() ? msg('编译和启动   setup → serve（前台，Ctrl+C 停止）', 'Build and start   setup → serve (foreground, Ctrl+C to stop)') : pluginHint()] : []),
    msg('会话分享   share [ID] CODE | revoke CODE | lock（当前授权服务或内核会话）', 'Share   share [ID] CODE | revoke CODE | lock (current agent or kernel session)'),
    msg('查询 Codex 待批请求   pending-codex THREAD_ID', 'Find a pending request   pending-codex THREAD_ID'),
    msg('已有库请跳过 init。口令和正文只在交互终端输入，不要写在命令中。', 'Skip init for existing vaults. Enter secrets and text only in the interactive terminal, never as arguments.'),
    msg('示例   fundlix-pass-memory doctor', 'Example   fundlix-pass-memory doctor')
  ].join('\n');
  const terminal = msg('请在本机交互终端直接运行，勿使用管道、重定向或聊天输入口令。', 'Use a local interactive terminal. No pipes, redirects or chat.');
  const ringHelp = macPreview ? msg('检查 PassAgent 并在单独终端运行 fundlix-pass-memory serve。', 'Check PassAgent and run fundlix-pass-memory serve in a separate terminal.') : msg('请检查 keyutils 和 Linux 会话密钥环，确保与宿主在同一授权终端中运行。', 'Check keyutils and use the same Linux session keyring as the host.');

  function ask(label, visible = false) {
    if (macPreview) {
      const script = fileURLToPath(new URL('./terminal.mjs', import.meta.url));
      const input = spawnSync(process.execPath, [script, label], {
        stdio: ['inherit', 'pipe', 'inherit'], timeout: 125000, maxBuffer: 16384
      });
      if (input.status === 0 && input.stdout?.length) return input.stdout;
      input.stdout?.fill(0);
      throw new Guidance(msg('已取消输入。', 'Input cancelled.'));
    }
    const result = spawnSync('/usr/bin/systemd-ask-password',
      ['--timeout=120', '--emoji=no', '-n', '--echo=' + (visible ? 'yes' : 'no'), label],
      { stdio: ['inherit', 'pipe', 'inherit'], timeout: 125000, maxBuffer: 16384 });
    check(result.status === 0 && result.stdout.length,
      msg('输入为空、超时或已取消。若没有出现提示，请运行 fundlix-pass-memory doctor。', 'Empty, timed out or cancelled. If no prompt appeared, run fundlix-pass-memory doctor.'));
    return result.stdout;
  }
  function password(label, confirm, fn) {
    const pass = ask(label + msg(' (至少 16 字节):', ' (at least 16 bytes):'));
    try {
      check(pass.length >= 16 && pass.length <= 1024, msg('口令长度须为 16 至 1024 字节。', 'Passphrase must be 16–1024 bytes.'));
      if (confirm) {
        const again = ask(msg('重复新口令:', 'Repeat new passphrase:'));
        try { check(pass.equals(again), msg('两次输入的口令不一致，未写入。', 'Passphrases did not match. Nothing written.')); } finally { again.fill(0); }
      }
      return fn(pass);
    } finally { pass.fill(0); }
  }
  function unlock(bytes, pass) {
    try { return decode(bytes, pass); }
    catch { throw new Guidance(msg('无法解密。请核对相应口令和文件完整性，保留原件。', 'Cannot decrypt. Check the passphrase and file integrity. Keep the original.')); }
  }
  function seal(records, pass) {
    const bytes = encode(records, pass);
    const copy = decode(bytes, pass).records;
    check(copy.size === records.size && [...records].every(([k, v]) => copy.get(k) === v));
    return bytes;
  }
  function confirm(word) {
    check(ask(msg('输入 ', 'Type ') + word + msg(' 确认:', ' to confirm:'), true).toString() === word, msg('已取消，未执行该操作。', 'Cancelled. No action taken.'));
  }
  // No vault access, TTY prompt, key enumeration or forwarding of probe output.
  function doctor() {
    const probe = (bin, args) => spawnSync(bin, args, { stdio: 'ignore', timeout: 3000 }).status === 0;
    const linux = process.platform === 'linux';
    if (process.platform === 'darwin' && !macPreview) {
      console.log('Pass sharing (optional) disabled');
      console.log(msg('需要 Apple Silicon、本机 APFS、Node.js 24.24+ (24.x) / 26.11.1+ (26.x) 和已启用的源码预览。',
        'Requires Apple Silicon, local APFS, Node.js 24.24+ (24.x) / 26.11.1+ (26.x) and an enabled source preview.'));
      process.exitCode = 1;
      return;
    }
    if (macPreview) {
      const local = localAPFS(homedir(), true);
      const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
      console.log(command, version, '· macOS arm64 · Node.js 24.24+ (24.x) / 26.11.1+ (26.x)');
      console.log('Local APFS', local ? 'OK' : 'unavailable · check owner, ACL, local APFS and /usr/bin/python3 (xcode-select --install)');
      console.log('TTY', tty ? 'OK' : 'unavailable · ' + terminal);
      console.log('Swift toolchain', toolchain() ? 'OK' : 'unavailable · ' + toolsHint());
      console.log('Pass sharing (optional)', sharingAvailable() ? 'OK' : 'disabled · ' + ringHelp);
      console.log(hasSource() ? command + ' setup → ' + command + ' serve · Ctrl+C' : pluginHint());
      console.log('FUNDLIX_PASS_PRIVATE=1 · DSH /pass request · Codex pass request · OpenCode pass_request');
      console.log('Codex / OpenCode · FUNDLIX_PASS_NODE=' + process.execPath);
      if (!local || !tty) process.exitCode = 1;
      return;
    }
    const checks = [
      ['Linux', linux, msg('仅支持 Linux 本地文件系统。macOS 和 Windows 暂无原生支持。', 'Linux local filesystems only. No native macOS or Windows support.')],
      ['Node.js 24.24+ (24.x) / 26.11.1+ (26.x)', supportedNode(process.versions.node), msg('请使用 Node.js 24.24.0 或 26.11.1。', 'Use Node.js 24.24.0 or 26.11.1.')],
      ['flock', linux && probe('/usr/bin/flock', ['--version']), msg('请安装 util-linux。', 'Install util-linux.')],
      ['systemd-ask-password', linux && probe('/usr/bin/systemd-ask-password',
        ['--timeout=120', '--emoji=no', '-n', '--echo=no', '--version']), msg('请检查 systemd 口令工具及选项支持。', 'Check systemd-ask-password and its options.')]
    ];
    console.log(command + ' ' + version + ' · ' + process.platform + ' · Node ' + process.version);
    for (const [name, ok, hint] of checks) console.log(name, ok ? 'OK' : 'unavailable · ' + hint);
    const visible = linux && probe(keyctl, ['describe', '@s']);
    console.log('Pass session keyring (optional)', visible ? msg('visible · 尚未验证写入权限。', 'visible · write access untested.') : msg('unavailable · 单独使用加密库无需密钥环。', 'unavailable · sharing disabled.'));
    if (linux && !visible) console.log(ringHelp);
    if (!checks.every(([, ok]) => ok)) process.exitCode = 1;
    else console.log(msg('本机工具齐备。首次运行 fundlix-pass-memory init，已有库请用 fundlix-pass-memory list。', 'Local tools ready. Run fundlix-pass-memory init for a new vault or fundlix-pass-memory list for an existing vault.'));
  }
  function read(backup = false) {
    try { return readBytes(backup ? id : undefined); }
    catch (err) {
      if (err.code !== 'ENOENT') throw err;
      throw new Guidance(backup ? msg('找不到备份文件。请核对文件位置。', 'Backup not found. Check its location.') :
        msg('未找到私人库。首次使用请运行 fundlix-pass-memory init，已有库请先核对当前系统账号和主目录。', 'Vault not found. Check your account and home directory before using fundlix-pass-memory init.'));
    }
  }
  function withBackup(fn) {
    const bytes = read(true);
    password(msg('备份口令', 'Backup passphrase'), false, pass => fn(unlock(bytes, pass).records, pass));
  }
  function create(records, previous) {
    password(msg('新库口令', 'New vault passphrase'), true, pass => {
      check(!previous || !pass.equals(previous), msg('库口令须与备份口令不同。', 'Choose a vault passphrase different from the backup passphrase.'));
      commit(seal(records, pass), true);
    });
    console.error(previous ? msg('已恢复，请用 list 和 show ID 核对记录。', 'Restored. Check records with list and show ID.') :
      msg('私人库已创建。运行 fundlix-pass-memory add，先试一条可重新创建的低敏文字。', 'Vault created. Try fundlix-pass-memory add with a low-sensitivity, reproducible example.'));
  }
  function manage() {
    if (action === 'init' || action === 'restore') {
      ensureNewVault();
      if (action === 'restore') return withBackup(create);
      console.error(msg('请单独保管新口令。遗失口令且没有可用备份时无法恢复。输入不会回显。', 'Keep your passphrase separately. Without it or a usable backup, recovery is impossible. Input is hidden.'));
      return create(new Map());
    }
    if (action === 'backup') check(!lstatSync(id, { throwIfNoEntry: false }), msg('备份目标已存在，请换用新文件名。', 'Backup exists. Choose a new filename.'));
    const bytes = read();
    password(msg('私人库口令', 'Vault passphrase'), false, pass => {
      const { records, keys } = unlock(bytes, pass);
      if (action === 'list' || action === 'search') {
        const query = action === 'search' ? line(msg('输入关键词（不回显）:', 'Keyword (hidden):')).toLowerCase() : '';
        let found = false;
        for (const [key, value] of records) {
          if (!value.toLowerCase().includes(query)) continue;
          console.log(key, Array.from(value.split('\n')[0]).slice(0, 32).join(''));
          found = true;
        }
        if (!found) console.error(records.size ? msg('未找到匹配记录。', 'No matching records.') : msg('库中还没有记录。运行 fundlix-pass-memory add 添加一条。', 'Empty vault. Run fundlix-pass-memory add.'));
        return;
      }
      if (action === 'backup' || action === 'rotate') {
        const backup = action === 'backup';
        password(backup ? msg('独立备份口令', 'Separate backup passphrase') : msg('新库口令', 'New vault passphrase'), true, next => {
          check(!next.equals(pass), msg('请使用不同于当前库口令的新口令。', 'Choose a different passphrase.'));
          const copy = seal(records, next);
          if (backup) {
            backupNew(id, copy);
            console.error(msg('已写入备份。请用 fundlix-pass-memory verify-backup FILE 核对，另存备份口令。', 'Backup saved. Run fundlix-pass-memory verify-backup FILE and keep the backup passphrase separately.'));
          } else {
            commit(copy, false);
            console.error(msg('已更换库口令。旧备份仍使用各自的备份口令。', 'Vault passphrase changed. Existing backups retain their original passphrases.'));
          }
        });
        return;
      }
      const key = action === 'add' ? token() : action === 'share' ? selectRecord(records) : id;
      if (action !== 'add') check(records.has(key), msg('未找到该记录。请用 list 核对记录 ID。', 'Record not found. Check the ID with list.'));
      if (action === 'show') { console.log(records.get(key)); return; }
      if (action === 'share') {
        const { host, binding } = preflight(code);
        if (host === 'codex') {
          check(Buffer.byteLength(contextText(records.get(key))) <= codexLimit,
            msg(`Codex 包装后上限为 ${codexLimit} 字节。未批准，请改选短记录或使用其他宿主。`,
                `Codex limit is ${codexLimit} bytes including framing. Not approved. Choose a shorter record or another host.`));
        }
        console.log(host, binding.slice(0, 12), msg('将允许该会话把以下原文发往模型。日志和历史副本无法撤回。', 'This session may send the text to the model. Logs and prior copies cannot be recalled.'));
        console.log(JSON.stringify(records.get(key)));
        console.log(msg('仅在核对当前会话的请求码后继续:', 'Verify this request code against the current session before continuing:'), code);
        confirm('SHARE');
        approve(code, grantFor(bytes, keys, key));
        console.error(host !== 'dsh' ? msg('已批准。请在 5 分钟内回到原会话读取一次。', 'Approved for one read in the original session within five minutes.') : msg('已批准。请在 5 分钟内回到原会话执行 /pass select。', 'Approved. Run /pass select in the original session within five minutes.'));
        return;
      }
      if (action === 'remove') {
        confirm('REMOVE');
        records.delete(key);
      } else {
        check(action === 'add' || action === 'replace');
        check(action !== 'add' || records.size < 128, msg('私人库已达 128 条。请先备份，再整理已有记录。', 'Vault full (128 records). Back up before removing any.'));
        records.set(key, line(msg('输入一条私人记忆（单行，不回显）:', 'Private memory (one line, hidden):')));
      }
      commit(seal(records, pass), false);
      console.log(key);
      if (action === 'add' && records.size === 1) console.error(msg('请用 list 核对首条记录，并用 backup FILE 创建独立加密备份。', 'Check your first record with list and create an independent backup with backup FILE.'));
    });
  }

  function main() {
    if (!action || ['help', '--help', '-h'].includes(action)) return console.log(usage);
    if (process.argv.length === 3 && ['--version', '-v'].includes(action)) return console.log(version);
    if (action === 'setup' && process.argv.length === 3) {
      console.log('PassAgent arm64 SHA-256', setup());
      console.log(command + ' doctor → ' + command + ' serve · Ctrl+C');
      return;
    }
    if (action === 'doctor' && process.argv.length === 3) return doctor();
    const nargs = { ...(macPreview && { serve: 0 }), init: 0, list: 0, search: 0, add: 0, show: 1, replace: 1, remove: 1, rotate: 0,
      'pending-codex': 1, 'verify-backup': 1, backup: 1, restore: 1, share: 2, revoke: 1, lock: 0 };
    check(Object.hasOwn(nargs, action) && (interactive || process.argv.length === 3 + nargs[action]),
      msg('命令或参数有误。运行 fundlix-pass-memory --help 查看用法。', 'Invalid arguments. Run fundlix-pass-memory --help.'));
    const valid = value => /^[a-f0-9]{32}$/.test(value);
    if (action === 'share' && !interactive) check(/^[a-f0-9]{6,32}$/.test(id), msg('记录 ID 需要 6 至 32 位小写十六进制字符。', 'Record ID requires 6–32 lowercase hex characters.'));
    if (['show', 'replace', 'remove'].includes(action)) check(valid(id), msg('记录 ID 须为 list 显示的 32 位小写十六进制值。', 'Use the full 32-character lowercase hex ID from list.'));
    if (action === 'share' || action === 'revoke') check(valid(action === 'share' ? code : id), msg('请核对 /pass request 给出的完整请求码。', 'Check the full request code from /pass request.'));
    check(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY, terminal);
    if (macPreview) {
      if (action === 'serve') return serve();
      check(!['pending-codex', 'lock', 'share', 'revoke'].includes(action) || sharingAvailable(),
        msg('本机分享服务未启动。', 'Session sharing disabled. ') + ringHelp);
      check(localAPFS(homedir(), true), msg('请检查本地 APFS、权限及 /usr/bin/python3（xcode-select --install）。', 'Check local APFS, permissions and /usr/bin/python3 (xcode-select --install).'));
      if (action === 'backup') check(localAPFS(dirname(id)));
      if (action === 'restore' || action === 'verify-backup') check(localAPFS(dirname(id)));
    } else check(process.platform === 'linux', msg('仅支持 Linux。请运行 fundlix-pass-memory doctor。', 'Linux only. Run fundlix-pass-memory doctor.'));
    if (action === 'pending-codex') {
      try {
        const pending = pendingCodex(id);
        console.log('codex', pending.fingerprint);
        console.log(command, 'share', pending.code);
      } catch { throw new Guidance(msg('本线程没有可核验的待批请求。', 'No verified pending request for this thread.')); }
    }
    else if (action === 'verify-backup') withBackup(records => console.log(msg('备份可解密，记录数 ', 'Backup readable. Record count ') + records.size));
    else if (action === 'lock') lock();
    else if (action === 'revoke') check(revoke(id), msg('未找到可撤销的请求或授权，可能已过期。', 'No pending request or grant found. It may have expired. ') + ringHelp);
    else {
      if (action === 'share') preflight(code);
      if (action === 'backup') {
        try {
          check(statSync(dirname(id)).isDirectory());
          accessSync(dirname(id), constants.W_OK | constants.X_OK);
        } catch { throw new Guidance(msg('备份目录不存在或不可写，请先选择本机 POSIX 目录。', 'Backup directory missing or not writable. Use a local POSIX directory.')); }
      }
      if (['list', 'show', 'search', 'backup', 'share'].includes(action)) readTransaction(manage);
      else transaction(manage);
    }
    console.error('OK');
  }
  try { main(); }
  catch (err) {
    if (err instanceof Guidance) console.error(err.message);
    else if (['lock', 'revoke', 'share'].includes(action)) console.error(msg('无法确认授权或撤销。请核对请求码及时限。', 'Cannot confirm authorization or revocation. Check the code and timeout. ') + ringHelp);
    else if (err.code === 'EEXIST') console.error(msg('目标已存在，未覆盖。请检查现有文件。', 'Destination exists. Nothing overwritten.'));
    else if (['EACCES', 'EPERM', 'ELOOP'].includes(err.code)) console.error(msg('访问受限。请核对文件所有者、权限和符号链接。', 'Access denied. Check ownership, permissions and symbolic links.'));
    else console.error(msg('未能确认完成。请检查目录、磁盘空间和文件系统。写入失败后先核对库或备份。', 'Could not confirm completion. Check the directory, space and filesystem, then verify vault or backup.'));
    process.exitCode = 1;
  }
}
