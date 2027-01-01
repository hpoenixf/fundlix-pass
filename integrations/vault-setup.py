"""Test installed npm packages outside the checkout. No real profiles or model requests."""
from pathlib import Path
import hashlib, os, re, subprocess, sys, tempfile
import pexpect

dsh, hosts = [Path(arg).resolve(strict=True) for arg in sys.argv[1:]]
assert sys.platform == 'darwin'
with tempfile.TemporaryDirectory() as temp:
    home = Path(temp).resolve()
    env = dict(PATH=os.environ['PATH'], HOME=str(home), FUNDLIX_PASS_LANG='en',
               npm_config_userconfig='/dev/null', npm_config_audit='false', npm_config_fund='false')
    vault = home/'.fundlix-private'
    helper = vault/'PassAgent'
    first = home/'a/node_modules/.bin/fundlix-dsh-memory'
    second = home/'a/node_modules/.bin/fundlix-pass-memory'
    def run(*args, ok=True):
        result = subprocess.run(args, cwd=home, env=env, capture_output=True, text=True, timeout=210)
        assert (result.returncode == 0) == ok, (args[1], result.returncode)
        return result.stdout + result.stderr
    def tty(cli, action, inputs=()):
        child = pexpect.spawn(str(cli), action.split(), env=env, cwd=str(home), timeout=45, encoding='utf8')
        try:
            for item in inputs:
                child.expect_exact(':')
                child.sendline(item)
            child.expect(pexpect.EOF)
            result = child.before
        finally:
            child.close(force=True)
        assert child.exitstatus == 0 and phrase not in result
        return result
    def setup(cli):
        output = run(cli, 'setup')
        sha = hashlib.sha256(helper.read_bytes()).hexdigest()
        assert sha in output and helper.stat().st_mode & 0o7777 == 0o700
        assert run('/usr/bin/lipo', '-archs', helper).strip() == 'arm64'
        run('/usr/bin/codesign', '--verify', '--strict', helper)
        print('Installed local PassAgent', sha, flush=True)
        return sha
    def serve(cli, other):
        server = pexpect.spawn(str(cli), ['serve'], cwd=str(home), env=env, encoding='utf8', timeout=30)
        try:
            server.expect_exact('Pass agent ready')
            assert 'Pass sharing (optional) OK' in tty(other, 'doctor')
            assert 'Ctrl+C' in run(other, 'setup', ok=False)
            server.sendcontrol('c')
            server.expect(pexpect.EOF)
        finally:
            server.close(force=True)
        assert 'disabled' in tty(other, 'doctor')
    phrase = 'invented-passphrase-setup'
    run('npm','install','--ignore-scripts','--prefix','a',dsh)
    assert not helper.exists()
    sha = setup(first)
    assert not (vault/'vault').exists()
    tty(first, 'init', [phrase,phrase])
    rid = re.search('[a-f0-9]{32}',tty(first,'add',[phrase,'paper kites']))[0]
    backup = 'fixture-backup-only'
    tty(first,'backup archive',[phrase,backup,backup])
    run('npm','install','--ignore-scripts','--prefix','a',hosts)
    assert 'paper kites' in tty(second,'show '+rid,[phrase])
    tty(second,'replace '+rid,[phrase,'blue kites'])
    original = (vault/'vault').read_bytes()
    serve(first,second)
    source = home/'a/node_modules/@fundlix/pass-plugins/src/private/PassAgent.swift'
    swift = source.read_bytes()
    assert swift == (home/'a/node_modules/@fundlix/dsh-pass/private/PassAgent.swift').read_bytes()
    source.write_bytes(b'not valid swift')
    assert 'Swift build failed' in run(second,'setup',ok=False)
    assert hashlib.sha256(helper.read_bytes()).hexdigest() == sha
    source.write_bytes(swift)
    # An earlier local build can have another code identity. Preserve its
    # exact bytes, roll back while stopped, then upgrade from the other CLI.
    other = home/'PassAgent'
    run('/usr/bin/swiftc','-Onone','-target','arm64-apple-macosx13.0',source,'-o',other)
    other.chmod(0o700)
    legacy = hashlib.sha256(other.read_bytes()).hexdigest()
    assert legacy != sha
    other.replace(helper)
    assert setup(second) == sha
    previous = vault/('PassAgent.previous-' + legacy)
    assert hashlib.sha256(previous.read_bytes()).hexdigest() == legacy
    stale = subprocess.run([previous,'serve'],cwd=vault,env=env,capture_output=True,timeout=10)
    assert stale.returncode == 1 and b'ready' not in stale.stdout
    previous.replace(helper)
    serve(first,second)
    assert setup(first) == sha
    assert setup(second) == sha
    assert 'blue kites' in tty(first,'show '+rid,[phrase])
    serve(second,first)
    run('npm','uninstall','--ignore-scripts','--prefix','a','@fundlix/dsh-pass')
    assert not first.exists() and 'blue kites' in tty(second,'show '+rid,[phrase])
    serve(second,second)
    assert 'Record count 1' in tty(second,'verify-backup archive',[backup])
    run('npm','install','--ignore-scripts','--prefix','a',dsh)
    run('npm','uninstall','--ignore-scripts','--prefix','a','@fundlix/pass-plugins')
    assert not second.exists() and 'blue kites' in tty(first,'show '+rid,[phrase])
    serve(first,first)
    assert 'Record count 1' in tty(first,'verify-backup archive',[backup])
    assert (vault/'vault').read_bytes() == original and not list(vault.glob('.pass-build-*'))
    print('DSH-only setup, shared CLI, failed build, upgrade, rollback, repeat setup, restart, both uninstalls OK')
