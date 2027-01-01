"""Exercise the real terminal reader without a shell or personal data."""
import signal, os, pty, select, subprocess, time, termios, tty

def run(chunks, expected=None, status=None):
    master, slave = pty.openpty()
    with subprocess.Popen(['node', '../../src/private/terminal.mjs', 'READY'],
                          stdin=slave, stdout=subprocess.PIPE, stderr=slave) as p:
        ready = b''
        while b'READY' not in ready:
            assert select.select([master], [], [], 3)[0]
            ready += os.read(master, 1024)
        for data in chunks:
            if isinstance(data, float):
                time.sleep(data)
                assert p.poll() is None
            elif isinstance(data, signal.Signals):
                p.send_signal(data)
            else:
                while data:
                    data = data[os.write(master, data):]
        # A PTY consumer may wait for exit before reading control sequences.
        # Restoring raw mode after writing the reset hangs here on Darwin.
        try:
            output = p.communicate(timeout=5)[0]
        finally:
            if p.poll() is None:
                p.kill()
                p.wait()
        control = b''
        while not control.endswith(b'\n'):
            assert select.select([master], [], [], 1)[0]
            control += os.read(master, 4096)
        assert control.replace(b'\r\n', b'\n') == b'\x1b[?2004l\n'
        assert termios.tcgetattr(slave)[3] & termios.ECHO
        assert output == (expected or b'')
        assert (p.returncode == status if status is not None else
                (p.returncode == 0) == (expected is not None))
        assert termios.tcgetattr(slave)[3] & termios.ICANON
        tty.setraw(slave, termios.TCSANOW)
        assert not select.select([slave], [], [], 0)[0], 'unconsumed input'
    os.close(master)
    os.close(slave)

run([b'abc\x1b[D\x15hello\n'], b'hello')
run([b'x'*8200 + b'\x15hello\n'], b'hello')
run([b'hello world\r\n'], b'hello world')
run([b'hello\r', 0.03, b'\n'], b'hello')
run([b'hello\n', 0.04, b'world\n', 0.05, b'tail\n'])
run([b'\x1b[20', b'0~hello\n', 0.35, b'world\n', 0.25, b'tail\x1b[201~'])
run([b'\x1b[200~hello\x1b[201~\r'], b'hello')
run([b'\x1b[200~hello\r\n\x1b[201~'], b'hello')
run([b'x'*8193 + b'\r'], status=2)
run([b'x\x1b[D\n'], status=2)
run([b'abc\n\x15hello\n'])
full = '纸'.encode() * 2730 + b'ab'
run([full[:4096], 0.03, full[4096:], b'\r\n'], full)
run([full, b'x\n'], status=2)
run([b'cancel\x03'], status=1)
run([b'hello\r\r'], status=1)
for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGQUIT):
    run([b'cancel', sig], status=1)
print('PTY input checks passed')
