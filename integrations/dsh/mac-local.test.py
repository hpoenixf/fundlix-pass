#!/usr/bin/env python3
"""Real macOS CLI via a controlling PTY, fictional disposable records only.
Run from a dedicated new synthetic directory; never pass a real HOME or vault.
"""
import errno
import os
import pathlib
import pty
import re
import select
import signal
import sys
import tempfile
import time

assert sys.platform == 'darwin' and os.uname().machine == 'arm64'
assert len(sys.argv) in (3,4), 'usage: mac-local.test.py /absolute/path/to/node /isolated/test/parent [installed CLI]'
node = sys.argv[1]
parent = pathlib.Path(sys.argv[2]).resolve(strict=True)
cli = pathlib.Path(sys.argv[3]).resolve(strict=True) if len(sys.argv)==4 else pathlib.Path(__file__).resolve().with_name('memory-cli.mjs')
root = pathlib.Path(tempfile.mkdtemp(prefix='pass-mac-fixtures-', dir=parent)).resolve()
source = root / 'source-home'; source.mkdir(mode=0o700)
recovery = root / 'recovery-home'; recovery.mkdir(mode=0o700)
cancelled = root / 'cancelled-home'; cancelled.mkdir(mode=0o700)
passwd = 'FICTIONAL-local-phrase-one'
backup_pass = 'FICTIONAL-backup-phrase-two'
restored_pass = 'FICTIONAL-restored-phrase-three'
note = 'Fictional preference: examples use TypeScript'
backup = root / 'synthetic.backup'

def run(home, args, prompts, expected=0):
    pid, fd = pty.fork()
    if pid == 0:
        os.environ['HOME'] = str(home)
        os.execv(node, [node, str(cli), *map(str,args)])
    output = b''; remaining = list(prompts); start = 0; deadline = time.monotonic()+25
    try:
        while time.monotonic() < deadline:
            if not select.select([fd], [], [], .2)[0]:
                continue
            try:
                data = os.read(fd, 8192)
            except OSError as error:
                if error.errno == errno.EIO:
                    break
                raise
            if not data:
                break
            output += data
            if remaining and remaining[0][0].encode() in output[start:]:
                prompt, value = remaining.pop(0)
                start = len(output)
                os.write(fd, (value+'\n').encode() if value is not None else b'\x03')
        else:
            os.kill(pid, signal.SIGTERM)
            raise AssertionError('PTY timeout')
    finally:
        os.close(fd)
        _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status)
    assert code in (expected if isinstance(expected,tuple) else (expected,)) and not remaining, ('command failed', args[0], code, len(remaining))
    for secret in (passwd,backup_pass,restored_pass):
        assert secret.encode() not in output, 'test password unexpectedly echoed'
    print(args[0], 'PASS', flush=True)
    return output.decode(errors='replace')

run(cancelled,['init'],[('新库口令',None)],(1,-2,130))
assert not (cancelled/'.fundlix-private/vault').exists()
run(source,['init'],[('新库口令',passwd),('重复新口令',passwd)])
added=run(source,['add'],[('私人库口令',passwd),('输入一条私人记忆',note)])
assert note not in added, 'hidden record input unexpectedly echoed'
record=re.search(r'(?m)^([a-f0-9]{32})\r?$',added).group(1)
assert note in run(source,['show',record],[('私人库口令',passwd)])
assert record in run(source,['list'],[('私人库口令',passwd)])
run(source,['backup',backup],[('私人库口令',passwd),('独立备份口令',backup_pass),('重复新口令',backup_pass)])
assert '记录数 1' in run(source,['verify-backup',backup],[('备份口令',backup_pass)])
run(recovery,['restore',backup],[('备份口令',backup_pass),('新库口令',restored_pass),('重复新口令',restored_pass)])
assert note in run(recovery,['show',record],[('私人库口令',restored_pass)])
for path in (source/'.fundlix-private/vault',recovery/'.fundlix-private/vault',backup):
    assert note.encode() not in path.read_bytes()
for args in (['share',record,'a'*32],['revoke','a'*32],['lock']):
    assert 'DSH 会话分享仅支持 Linux' in run(source,args,[],1)
assert not (source/'.fundlix-private/grants.lock').exists()
assert '未找到' not in run(source,['show',record],[('私人库口令',passwd)])
run(source,['remove',record],[('私人库口令',passwd),('输入 REMOVE 确认','REMOVE')])
assert '库中还没有记录' in run(source,['list'],[('私人库口令',passwd)])
print('PASS: cancellation, no secret echo, cold recovery and fail-closed DSH sharing')
