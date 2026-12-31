"""Only temporary homes and invented data. Launch a fresh installed CLI per operation."""
import fcntl, os, pty, re, select, subprocess, sys, tempfile, time, termios
from pathlib import Path

core, dsh, exchange = map(lambda p: Path(p).absolute(), sys.argv[1:4])
mac = sys.platform == 'darwin'
assert mac or sys.platform == 'linux'
phrase = 'disposable-vault-example'
rotated = 'disposable-rotated-example'
backup = 'disposable-backup-example'
body = '纸' * 2730 + 'ab'

def run(binary, args, inputs=(), success=True):
    master, slave = pty.openpty()
    env = dict(os.environ, HOME=str(home), FUNDLIX_PASS_LANG='en', FUNDLIX_PASS_MACOS_PREVIEW='1')
    original = termios.tcgetattr(slave)[3]
    def controlling_terminal():
        os.setsid()
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)
    try:
        with subprocess.Popen([binary, *args], env=env, preexec_fn=None if mac else controlling_terminal, stdin=slave, stdout=slave, stderr=slave) as p:
            out = b''
            start = time.monotonic()
            index = offset = 0
            try:
                while True:
                    assert time.monotonic()-start < 45, (args[0], index)
                    if not select.select([master], [], [], .1)[0]:
                        if p.poll() is not None: break
                        continue
                    out += os.read(master, 65536)
                    if index < len(inputs) and b':' in out[offset:]:
                        offset = len(out)
                        if inputs[index] != 'REMOVE':
                            while termios.tcgetattr(slave)[3] & termios.ECHO:
                                assert time.monotonic()-start < 45, (args[0], 'echo enabled')
                                time.sleep(.01)
                        data = inputs[index].encode() + b'\n'
                        while data: data = data[os.write(master, data):]
                        index += 1
            finally:
                if p.poll() is None: p.kill()
            assert index == len(inputs) and (p.returncode == 0) == success, (args[0], index, p.returncode)
        assert termios.tcgetattr(slave)[3] & termios.ECHO == original & termios.ECHO
        assert all(word.encode() not in out for word in (phrase, rotated, backup))
        return out.decode()
    finally:
        os.close(master)
        os.close(slave)

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    home = root/'profile'
    home.mkdir(mode=0o700)
    vault = home/'.fundlix-private/vault'
    local = root/'copy'
    if len(sys.argv) == 5:
        rid = (exchange/'id').read_text()
        assert re.fullmatch('[0-9a-f]{32}', rid)
        local.write_bytes((exchange/'encrypted').read_bytes())
        local.chmod(0o600)
        run(core, ['restore',local], [backup,phrase,phrase])
        assert body in run(dsh, ['show',rid], [phrase])
        run(core, ['restore',local], success=False)
        print('Cross-OS restore and existing-vault refusal passed', sys.platform)
    else:
        if mac:
            assert 'disabled' in run(core, ['doctor'])
            for action in ['share','revoke','pending-codex','lock']:
                assert 'disabled' in run(dsh, [action]+([] if action=='lock' else ['a'*32]), success=False)
            assert not vault.exists()
        run(core, ['init'], [phrase,phrase])
        rid = re.search('[0-9a-f]{32}', run(dsh,['add'],[phrase,'fixture'])).group()
        assert rid in run(core,['search'],[phrase,'fixture'])
        run(core,['replace',rid],[phrase,body])
        assert body in run(dsh,['show',rid],[phrase])
        run(dsh,['rotate'],[phrase,rotated,rotated])
        before = vault.read_bytes()
        with (vault.parent/'lock').open('rb') as guard:
            fcntl.flock(guard, fcntl.LOCK_SH | fcntl.LOCK_NB)
            run(core,['add'],success=False)
            assert rid in run(dsh,['list'],[rotated])
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
            run(core,['list'],success=False)
        assert before == vault.read_bytes()
        assert body.encode() not in before
        run(core,['list'],[phrase],False)
        vault.chmod(0o644)
        run(core,['list'],success=False)
        vault.chmod(0o600)
        assert before == vault.read_bytes()
        run(core,['backup',local],[rotated,backup,backup])
        run(dsh,['verify-backup',local],[backup])
        exchange.mkdir()
        (exchange/'id').write_text(rid)
        (exchange/'encrypted').write_bytes(local.read_bytes())
        local.write_bytes(local.read_bytes()[:-1])
        run(core,['verify-backup',local],[backup],False)
        assert before == vault.read_bytes()
        run(dsh,['remove',rid],[rotated,'REMOVE'])
        assert rid not in run(core,['list'],[rotated])
        assert not list(vault.parent.glob('*.tmp'))
        print('Installed CLI vault lifecycle passed', sys.platform)
