"""Cross-read a full UTF-8 record through both installed CLI entry points."""
import os
import re
import sys
from pathlib import Path
import pexpect
import tempfile

core, dsh = map(os.path.abspath, sys.argv[1:])
with tempfile.TemporaryDirectory() as home:
    env = dict(os.environ, HOME=home, FUNDLIX_PASS_LANG='en')
    def run(binary, args, inputs):
        child = pexpect.spawn(binary, args, env=env, timeout=30, encoding='utf-8')
        try:
            for value in inputs:
                child.expect_exact(':')
                child.sendline(value)
            child.expect(pexpect.EOF)
            result = child.before
        finally:
            child.close(force=True)
        assert child.exitstatus == 0 and password not in result
        return result

    password = 'fixture-password-only'
    full = '纸' * 2730 + 'ab'
    run(core, ['init'], [password, password])
    record = re.search('[0-9a-f]{32}', run(core, ['add'], [password, full]))[0]
    vault = Path(home) / '.fundlix-private/vault'
    before = vault.read_bytes()
    assert full.encode() not in before
    assert full in run(dsh, ['show', record], [password])
    assert vault.read_bytes() == before
    run(dsh, ['replace', record], [password, 'abc\x1b[D\x15paper kites'])
    assert 'paper kites' in run(core, ['show', record], [password])
    print('Shared CLI vault and TTY readback OK')
