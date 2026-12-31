"""Disposable TTY integration test. Run only from verify.sh with a fresh HOME."""
import os
import re
import sys
from pathlib import Path
import pexpect

home = Path.home()
assert home.name == 'test-private' and home.parent == Path(os.environ['DSH_HOME']).parent
binary = str(home.parent / 'consumer/node_modules/.bin/fundlix-dsh-memory')
vault = home / '.fundlix-private/vault'
password = 'only-a-test-password'
other = 'rotated-test-password'
backup = 'separate-backup-password'
note = '测试用记忆：喜欢纸鸢。'

def run(args, inputs, ok=True):
    child = pexpect.spawn(binary, args, timeout=18, encoding='utf8')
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

if sys.argv[1] == 'prepare':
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
    run(['rotate'], [password, other, other])
    run(['list'], [password], False)
    run(['replace', rid], [other, 'changed'])
    assert 'changed' in run(['show', rid], [other])
    run(['remove', rid], [other, 'REMOVE'])
    run(['show', rid], [other], False)
    vault.rename(home / 'detached')
    run(['restore', str(home / 'copy')], [backup, password, password])
    assert note in run(['show', rid], [password])
    (home / 'test-id').write_text(rid)
elif sys.argv[1] == 'share':
    rid = (home / 'test-id').read_text()
    args = ['share', rid, sys.argv[2]]
    run(args, [password, 'CANCEL'], False)
    assert note in run(args, [password, 'SHARE'])
elif sys.argv[1] == 'revoke':
    run(['revoke', sys.argv[2]], [])
else:
    raise ValueError()
