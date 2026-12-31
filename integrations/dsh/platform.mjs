// Local filesystem and terminal adapters. macOS does not provide DSH session grants.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const python = '/usr/bin/python3';
const macStorage = fileURLToPath(new URL('./mac-storage.py', import.meta.url));
export const macLocal = process.platform === 'darwin' && process.arch === 'arm64';
export const linuxLocal = process.platform === 'linux';
export const localPlatform = linuxLocal || macLocal;
export const probe = (bin, args) => spawnSync(bin, args, { stdio: 'ignore', timeout: 3000 }).status === 0;
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
export const macTools = () => macLocal && nodeMajor === 24 && nodeMinor >= 24 && probe(python, ['-I', '-c', 'import fcntl, getpass, termios, signal, warnings, ctypes']) && probe(python, ['-I', macStorage, '--probe']);

// Python only borrows an already checked open file description. The Node parent
// retains its descriptor until its transaction ends; no lock file replacement.
export function acquireLocalLock(fd, flags) {
  if (linuxLocal) return spawnSync('/usr/bin/flock', [...flags, '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] });
  if (!macLocal || flags.length !== 1 || flags[0] !== '-n') return { status: -1 };
  return spawnSync(python, ['-I', '-c', `import fcntl,sys
try:
    fcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit(1)
except OSError:
    sys.exit(2)
`], { stdio: ['ignore', 'ignore', 'ignore', fd], timeout: 3000 });
}

// Both Darwin storage qualification and ACL checks refer to the same opened
// descriptor as the caller's POSIX owner/mode checks. No pathname ACL lookup.
export function checkedLocalFD(fd) {
  if (!macLocal) return linuxLocal;
  return spawnSync(python, ['-I', macStorage], {
    stdio: ['ignore', 'ignore', 'ignore', fd], timeout: 3000
  }).status === 0;
}

// getpass refuses a non-terminal fallback. Timeout/cancellation raises inside
// Python so its finally block restores terminal settings before it exits.
const macPrompt = `import getpass,os,signal,sys,warnings

def abort(*_):
    raise KeyboardInterrupt

for sig in (signal.SIGALRM,signal.SIGINT,signal.SIGTERM,signal.SIGHUP):
    signal.signal(sig,abort)
signal.alarm(120)
try:
    fd=os.open('/dev/tty',os.O_RDWR|os.O_NOCTTY)
    try:
        if not os.isatty(fd):
            sys.exit(1)
    finally:
        os.close(fd)
    warnings.simplefilter('error',getpass.GetPassWarning)
    if sys.argv[1]=='yes':
        with open('/dev/tty','w',encoding='utf-8',errors='strict') as out:
            out.write(sys.argv[2]+' '); out.flush()
        with open('/dev/tty','r',encoding='utf-8',errors='strict') as tty:
            raw=tty.readline(8193)
        if not raw.endswith('\\n'):
            sys.exit(1)
        value=raw[:-1]
    else:
        value=getpass.getpass(sys.argv[2]+' ')
    sys.stdout.buffer.write(value.encode('utf-8'))
except (KeyboardInterrupt,EOFError,OSError,UnicodeError,getpass.GetPassWarning):
    sys.exit(1)
finally:
    signal.alarm(0)
`;
export function terminalInput(label, visible) {
  const options = { stdio: ['inherit', 'pipe', 'inherit'], timeout: 125000, maxBuffer: 16384 };
  if (linuxLocal) return spawnSync('/usr/bin/systemd-ask-password',
    ['--timeout=120', '--emoji=no', '-n', '--echo=' + (visible ? 'yes' : 'no'), label], options);
  if (!macLocal) return { status: -1, stdout: Buffer.alloc(0) };
  return spawnSync(python, ['-I', '-c', macPrompt, visible ? 'yes' : 'no', label], options);
}
