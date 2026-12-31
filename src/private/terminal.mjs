// Single-line input only. Keep reading an oversized line through Enter so its
// tail cannot become the next command. Never return a truncated prefix.
import { stdin, stderr } from 'node:process';
const buf = Buffer.alloc(8192);
let n = 0, invalid = false;
function finish(ok) {
  stdin.pause();
  stdin.setRawMode(false);
  stderr.write('\n');
  if (ok && !invalid && n) {
    process.stdout.write(buf.subarray(0, n), () => buf.fill(0));
  } else {
    buf.fill(0);
    process.exitCode = invalid ? 2 : 1;
  }
  clearTimeout(timer);
}
const timer = setTimeout(() => finish(false), 120000);
if (!stdin.isTTY || !stderr.isTTY) process.exit(1);
stdin.setRawMode(true);
stderr.write(process.argv[2]);
stdin.on('data', chunk => {
  try {
    for (const [i, c] of chunk.entries()) {
      if (c === 3 || c === 4) return finish(false);
      if (c === 10 || c === 13) return finish(i === chunk.length - 1);
      if (invalid) continue;
      if (c === 8 || c === 127) {
        if (n) { do { n--; } while (n && (buf[n] & 192) === 128); }
      } else if (c === 21) n = 0;
      else if (c < 32 || n === buf.length) invalid = true;
      else buf[n++] = c;
    }
  } finally { chunk.fill(0); }
});
