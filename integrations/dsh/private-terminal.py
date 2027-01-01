"""Disposable TTY integration test. Run only from verify.sh with a fresh HOME."""
import os
import re
import sys
from pathlib import Path
import pexpect

home = Path.home()
assert home.parent == Path(os.environ['DSH_HOME']).parent
if sys.argv[1] == 'upgrade':
    assert sys.argv[2] in ('alpha', 'stable', 'patch', 'previous', 'current', 'v120', 'v121') and home.name == 'upgrade-' + sys.argv[2]
else:
    assert home.name == 'test-private'
binary = str(home.parent / 'consumer/node_modules/.bin/fundlix-dsh-memory')
vault = home / '.fundlix-private/vault'
password = 'only-a-test-password'
other = 'rotated-test-password'
backup = 'separate-backup-password'
note = '测试用记忆：喜欢纸鸢。'

def run(args, inputs, ok=True):
    child = pexpect.spawn(binary, args, timeout=32, encoding='utf8')
    log = ''
    for value in inputs:
        child.expect(':')
        log += child.before
        child.sendline(value)
    child.expect(pexpect.EOF)
    log += child.before
    child.close()
    assert (child.exitstatus == 0) == ok, args[0]
    assert password not in log and other not in log and backup not in log
    return log

if sys.argv[1] == 'upgrade':
    current = binary
    binary = str(home.parent / ('legacy-' + sys.argv[2]) / 'node_modules/.bin/fundlix-dsh-memory')
    run(['init'], [password, password])
    rid = re.search(r'[a-f0-9]{32}', run(['add'], [password, note]))[0]
    copy = str(home / 'snapshot')
    run(['backup', copy], [password, backup, backup])
    old = vault.read_bytes()
    binary = current
    assert note in run(['show', rid], [password])
    assert '记录数 1' in run(['verify-backup', copy], [backup])
    assert old == vault.read_bytes()
    run(['replace', rid], [password, 'edited after upgrade'])
    assert 'edited after upgrade' in run(['show', rid], [password])
    if sys.argv[2] in ('current', 'v120', 'v121'):
        binary = str(home.parent / ('legacy-' + sys.argv[2]) / 'node_modules/.bin/fundlix-dsh-memory')
        assert 'edited after upgrade' in run(['show', rid], [password])
        binary = current
    vault.rename(home / 'upgraded')
    run(['restore', copy], [backup, other, other])
    assert note in run(['show', rid], [other])
elif sys.argv[1] == 'prepare':
    assert not vault.exists()
    assert '未找到私人库' in run(['list'], [], False)
    assert '长度' in run(['init'], ['short'], False)
    assert '不一致' in run(['init'], [password, other], False)
    assert not vault.exists()
    assert 'fundlix-dsh-memory add' in run(['init'], [password, password])
    assert '已存在' in run(['init'], [], False)
    assert '库中还没有记录' in run(['list'], [password])
    result = run(['add'], [password, note])
    assert 'backup FILE' in result
    assert note not in result
    rid = re.search(r'[a-f0-9]{32}', result)[0]
    assert note in run(['show', rid], [password])
    assert note.encode() not in vault.read_bytes()
    for text in ('x'*2049, '纸'*2730 + 'ab'):
        assert text not in run(['replace', rid], [password, text])
        assert text in run(['show', rid], [password])
    before = vault.read_bytes()
    for args in (['add'], ['replace', rid]):
        run(args, [password, '纸'*2731], False)
        assert before == vault.read_bytes()
    run(['replace', rid], [password, note])
    run(['backup', str(home / 'absent' / 'file')], [], False)
    run(['share', '0'*32], [], False)
    run(['add'], [password, 'never-share-this-fixture'])
    assert rid in run(['search'], [password, '纸鸢'])
    assert '无法解密' in run(['list'], [other], False)
    missing = str(home / 'private-filename-marker')
    failure = run(['verify-backup', missing], [], False)
    assert '找不到备份' in failure and 'private-filename-marker' not in failure
    run(['backup', str(home / 'copy')], [password, backup, backup])
    copy = home / 'copy'
    original = copy.read_bytes()
    assert '已存在' in run(['backup', str(copy)], [], False)
    assert original == copy.read_bytes()
    snapshot = vault.read_bytes()
    report = run(['verify-backup', str(copy)], [backup])
    assert '记录数 2' in report and note not in report and rid not in report
    run(['verify-backup', str(copy)], [password], False)
    failure = run(['share', rid, 'invalid-code'], [], False)
    assert '请求码' in failure and rid not in failure and 'invalid-code' not in failure
    assert original == copy.read_bytes() and snapshot == vault.read_bytes()
    before = vault.read_bytes()
    run(['rotate'], [password, other, password], False)
    assert before == vault.read_bytes()
    run(['remove', rid], [password, 'CANCEL'], False)
    assert before == vault.read_bytes()
    run(['rotate'], [password, other, other])
    run(['list'], [password], False)
    run(['replace', rid], [other, 'changed'])
    assert 'changed' in run(['show', rid], [other])
    run(['remove', rid], [other, 'REMOVE'])
    run(['show', rid], [other], False)
    before = vault.read_bytes()
    assert '已存在' in run(['restore', str(copy)], [], False)
    assert before == vault.read_bytes()
    vault.rename(home / 'detached')
    run(['restore', str(copy)], [other], False)
    assert not vault.exists()
    copy.write_bytes(original[:len(original)//2])
    run(['verify-backup', str(copy)], [backup], False)
    run(['restore', str(copy)], [backup], False)
    assert not vault.exists()
    copy.write_bytes(original)
    run(['verify-backup', str(copy)], [backup])
    run(['restore', str(copy)], [backup, backup, backup], False)
    assert not vault.exists()
    run(['restore', str(home / 'copy')], [backup, password, password])
    assert note in run(['show', rid], [password])
    (home / 'test-id').write_text(rid)
elif sys.argv[1] == 'cancel-pending':
    rid = (home / 'test-id').read_text()
    child = pexpect.spawn(binary, ['share', rid, sys.argv[2]], timeout=25, encoding='utf8')
    child.expect('私人库口令')
    child.expect(':')
    child.sendline(password)
    child.expect('输入 SHARE 确认:')
    assert rid in run(['list'], [password])
    run(['lock'], [])
    child.sendline('SHARE')
    child.expect(pexpect.EOF)
    child.close()
    assert child.exitstatus == 1
elif sys.argv[1] == 'share':
    rid = (home / 'test-id').read_text()
    args = ['share', rid, sys.argv[2]]
    run(args, [password, 'CANCEL'], False)
    run(['share', rid[:8], sys.argv[2]], [password, 'CANCEL'], False)
    assert note in run(['share', sys.argv[2]], [password, '1', 'SHARE'])
elif sys.argv[1] == 'rotate':
    run(['rotate'], [password, other, other])
    assert note in run(['show', (home / 'test-id').read_text()], [other])
elif sys.argv[1] == 'lock':
    run(['lock'], [])
elif sys.argv[1] == 'revoke':
    # A writer waiting for a password must not block emergency revocation.
    writer = pexpect.spawn(binary, ['add'], timeout=10, encoding='utf8')
    try:
        writer.expect(':')
        assert '操作正在进行中' in run(['list'], [], False)
        run(['revoke', sys.argv[2]], [])
    finally:
        writer.close(force=True)
    assert '测试用记忆' in run(['list'], [password])
else:
    raise ValueError()
