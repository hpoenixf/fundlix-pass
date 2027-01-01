// Run only against verify.sh's disposable loopback host. Do not print its
// login URL, request codes, command results or Playwright traces in CI.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, globSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { zstdDecompressSync } from 'node:zlib';
import { chromium } from 'playwright-core';

let stage = 'open test profile';
async function verify(browser, url) {
  assert.equal(globSync('sessions/**/session.v4.jsonl.zstd', { cwd: process.env.DSH_HOME }).length, 0);
  const page = await browser.newPage({ locale: 'zh-CN' });
  page.setDefaultTimeout(20000);
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  stage = 'dismiss preview and optional sign-in';
  const notice = page.getByRole('button', { name: /^(继续|Continue)$/ });
  const login = page.getByRole('dialog', { name: /^(开始使用|Get started)$/ });
  await notice.or(login).first().waitFor();
  if (await notice.isVisible()) await notice.click();
  await login.getByRole('button', { name: /^(关闭|Close)$/ }).click();

  const welcome = page.locator('[data-content-phase="hero"]');
  const input = welcome.locator('[role="textbox"][contenteditable="true"]');
  stage = 'create first workspace and editable blank session';
  await input.waitFor();
  const panel = welcome.getByRole('region', { name: 'Fundlix Pass' });
  async function command(action, expected) {
    stage = 'submit /pass ' + action;
    await input.fill('/pass ' + action);
    await input.press('Enter');
    stage = 'display /pass ' + action;
    await panel.getByText(expected).waitFor();
    const text = await panel.innerText();
    assert.ok(!/纸鸢|never-share-this-fixture|only-a-test-password/.test(text));
    return text;
  }
  await command('help', /终端确认/);
  await panel.getByText(/隐藏仅关闭提示/).waitFor();
  await panel.getByRole('button', { name: '隐藏 Pass 提示' }).click();
  await panel.waitFor({ state: 'detached' });
  await command('status', /^Off/);
  await command('select', /先执行/);
  const request = await command('request', /fundlix-dsh-memory share [a-f0-9]{32}/);
  const code = request.match(/share ([a-f0-9]{32})/)[1];
  const terminal = action => {
    stage = 'terminal ' + action;
    execFileSync('python3', [join(import.meta.dirname, 'private-terminal.py'), action, code],
      { stdio: 'pipe', timeout: 45000 });
  };
  await command('status', /等待终端批准/);
  terminal('share');
  await command('status', /终端已批准/);
  await command('select', /此会话已授权一条记忆/);
  terminal('revoke');
  await command('status', /授权未就绪/);
  await command('clear', /本会话已停止注入/);
  await input.waitFor();

  // The browser must not start a model turn. Check the actual test profile,
  // including the command lifecycle, independently of the visible DOM.
  stage = 'inspect disposable DSH session';
  // Acknowledgments can precede the corresponding compressed log flush.
  for (let attempt = 0; attempt < 40; attempt++) {
    const logs = globSync('sessions/**/session.v4.jsonl.zstd', { cwd: process.env.DSH_HOME });
    for (const file of logs) {
      const bytes = readFileSync(join(process.env.DSH_HOME, file));
      if (!bytes.length) continue;
      const text = zstdDecompressSync(bytes).toString();
      if (!text.includes(code)) continue;
      const session = text.trim().split('\n').map(line => JSON.parse(line));
      const commands = session.filter(e => e.type === 'command/done');
      if (!commands.at(-1)?.data.text?.includes('本会话已停止注入')) continue;
      assert.ok(commands.length >= 7 && commands.some(e => e.data.text?.includes(code)));
      assert.ok(!session.some(e => e.type === 'turn/start'));
      assert.ok(!/纸鸢|never-share-this-fixture|only-a-test-password/.test(text));
      return;
    }
    await wait(250);
  }
  assert.fail('Missing final command receipt');
}

let browser;
try {
  const url = new URL(readFileSync(process.argv[2], 'utf8').match(/http:\/\/127\.0\.0\.1:\d+\S*/)[0]);
  browser = await chromium.launch({ channel: 'chrome' });
  await verify(browser, url);
  console.log('Chrome + DSH Web blank session: request, TTY approval, select, revoke, clear OK; no model turn');
} catch (error) {
  console.error('DSH browser check failed at', stage, error.name);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
