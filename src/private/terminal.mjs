// One hidden line. Bracketed paste keeps the TTY in raw mode until the paste
// ends, even on rejection. For legacy terminals drain queued input until idle.
import { stdin, stderr } from 'node:process';
if (!stdin.isTTY || !stderr.isTTY) process.exit(1);
const buf = Buffer.alloc(8192);
const begin = '\x1b[200~', end = '\x1b[201~';
let n = 0, invalid = false, paste = false, escape = '';
let ending = 0, rejected = false, idle, done = false;
function finish(ok) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  clearTimeout(idle);
  stdin.pause();
  // Darwin waits for queued PTY output when restoring terminal attributes.
  stdin.setRawMode(false);
  stderr.write('\x1b[?2004l\n');
  if (ok && !invalid && !rejected && n) {
    process.stdout.write(buf.subarray(0, n), () => buf.fill(0));
  } else {
    buf.fill(0);
    process.exitCode = invalid ? 2 : 1;
  }
}
const timer = setTimeout(() => finish(false), 120000);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) {
  process.once(signal, () => finish(false));
}
stdin.on('end', () => finish(false));
stdin.on('error', () => finish(false));
stdin.setRawMode(true);
stderr.write('\x1b[?2004h' + process.argv[2]);
function byte(c) {
  if (escape || c === 27) {
    escape += String.fromCharCode(c);
    const target = paste ? end : begin;
    if (target.startsWith(escape)) {
      if (escape === target) {
        if (!paste && ending) rejected = true;
        paste = !paste;
        escape = '';
      }
      return;
    }
    escape = '';
    if (ending) rejected = true;
    invalid = true;
    if (c === 27) { escape = '\x1b'; return; }
  }
  if (ending) {
    if (ending === 13 && c === 10) ending = 10;
    else rejected = true;
    return;
  }
  if (c === 10 || c === 13) { ending = c; return; }
  if (!paste && (c === 3 || c === 4)) { rejected = true; ending = -1; return; }
  if (!paste && c === 21) { buf.fill(0); n = 0; invalid = false; return; }
  if (invalid) return;
  if (!paste && (c === 8 || c === 127)) {
    if (n) { do { n--; } while (n && (buf[n] & 192) === 128); }
  } else if (c < 32 || c === 127 || n === buf.length) invalid = true;
  else buf[n++] = c;
}
stdin.on('data', chunk => {
  try {
    clearTimeout(idle);
    for (const c of chunk) byte(c);
    if (ending && !paste) idle = setTimeout(() => finish(!escape), 150);
  } finally { chunk.fill(0); }
});
