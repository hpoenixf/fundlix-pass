"""Disposable TTY integration test. Run only from verify.sh with a fresh HOME."""
import os
import re
import sys
from pathlib import Path
import pexpect

home = Path.home()
assert home.name == ('upgrade' if sys.argv[1] == 'upgrade' else 'test-private') and home.parent == Path(os.environ['DSH_HOME']).parent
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
    binary = str(home.parent / 'legacy/node_modules/.bin/fundlix-dsh-memory')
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
    vault.rename(home / 'upgraded')
    run(['restore', copy], [backup, other, other])
    assert note in run(['show', rid], [other])
elif sys.argv[1] == 'prepare':
    assert not vault.exists()
    run(['init'], [password, password])
    result = run(['add'], [password, note])
    assert note not in result
    rid = re.search(r'[a-f0-9]{32}', result)[0]
    assert note in run(['show', rid], [password])
    assert note.encode() not in vault.read_bytes()
    run(['add'], [password, 'never-share-this-fixture'])
    assert rid in run(['search'], [password, '纸鸢'])
    run(['list'], [other], False)
    run(['backup', str(home / 'copy')], [password, backup, backup])
    copy = home / 'copy'
    original = copy.read_bytes()
    run(['backup', str(copy)], [password, backup, backup], False)
    assert original == copy.read_bytes()
    snapshot = vault.read_bytes()
    report = run(['verify-backup', str(copy)], [backup])
    assert '记录数 2' in report and note not in report and rid not in report
    run(['verify-backup', str(copy)], [password], False)
    run(['share', rid, 'invalid-code'], [], False)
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
    run(['restore', str(copy)], [backup, password, password], False)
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
    run(['lock'], [])
    child.sendline('SHARE')
    child.expect(pexpect.EOF)
    child.close()
    assert child.exitstatus == 1
elif sys.argv[1] == 'share':
    rid = (home / 'test-id').read_text()
    args = ['share', rid, sys.argv[2]]
    run(args, [password, 'CANCEL'], False)
    assert note in run(args, [password, 'SHARE'])
elif sys.argv[1] == 'revoke':
    # A writer waiting for a password must not block emergency revocation.
    writer = pexpect.spawn(binary, ['add'], timeout=10, encoding='utf8')
    try:
        writer.expect(':')
        run(['list'], [], False)
        run(['revoke', sys.argv[2]], [])
        run(['lock'], [])
    finally:
        writer.close(force=True)
    assert '测试用记忆' in run(['list'], [password])
else:
    raise ValueError()
