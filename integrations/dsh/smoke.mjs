// Test-only overlay for a disposable DSH Web profile. Never starts a model turn.
import assert from 'node:assert/strict';

export const name = 'pass-smoke';
export const inject = ['agents', 'tools', 'commands', 'systemPrompt'];

async function verify(ctx) {
  const tool = ctx.tools.get('mcp__pass__read_context');
  const privateMode = process.env.FUNDLIX_PASS_PRIVATE === '1';
  const local = process.env.FUNDLIX_PASS_NOTE === 'work';
  const expectedText = local ? /简体中文/ : /paper kites/;
  if (local || privateMode) {
    assert.equal(tool, undefined);
  } else {
    assert.ok(tool);
    const call = args => tool.execute(args, { signal: AbortSignal.timeout(5000) });
    const result = JSON.stringify(await call({}));
    assert.match(result, /paper kites/);
    assert.doesNotMatch(result, /painted clouds/);
    await assert.rejects(call({ recordId: 'other' }));
  }
  const first = await ctx.agents.create();
  try {
    const second = await ctx.agents.create();
    try {
      const command = async (action, expected = 'success', target = first) => {
        const run = await ctx.commands.execute(target.agent, '/pass ' + action, [], AbortSignal.timeout(5000));
        assert.equal(run.result.kind, expected);
        return run.result.text;
      };
      const brief = async ({ agent }) => {
        const assembly = await ctx.systemPrompt.assemble({ agent, session: agent.session, modelSelection: { model: 'fixture' } });
        return assembly.contexts.find(row => row.name === 'fundlix-pass:briefing')?.text ?? '';
      };
      await command('select', 'error');
      if (privateMode) {
        const { execFileSync } = await import('node:child_process');
        let code = (await command('request')).match(/[a-f0-9]{32}/)[0];
        const terminal = action => execFileSync('python3',
          [import.meta.dirname + '/private-terminal.py', action, code], { stdio: 'pipe' });
        await command('select', 'error');
        terminal('cancel-pending');
        await command('select', 'error');
        assert.equal(await brief(first), '');
        code = (await command('request')).match(/[a-f0-9]{32}/)[0];
        terminal('share');
        assert.equal(await brief(first), '');
        await command('select', 'error', second);
        assert.doesNotMatch(await command('select'), /纸鸢/);
        assert.match(await brief(first), /纸鸢/);
        assert.doesNotMatch(await brief(first), /never-share-this-fixture/);
        assert.equal(await brief(second), '');
        terminal('revoke');
        assert.equal(await brief(first), '');
        return;
      }
      assert.match(await command('preview'), expectedText);
      assert.equal(await brief(first), '');
      await command('select', 'error', second);
      await command('select');
      assert.match(await brief(first), expectedText);
      assert.doesNotMatch(await brief(first), /painted clouds|unselected/);
      assert.equal(await brief(second), '');
      if (local) {
        const { execFileSync } = await import('node:child_process');
        execFileSync(process.env.DSH_NOTE_TEST_BIN, ['replace', 'work'], { input: 'New preference', stdio: 'pipe' });
        assert.equal(await brief(first), '');
        await command('select', 'error');
        assert.match(await command('preview'), /New preference/);
        await command('select');
        assert.match(await brief(first), /New preference/);
      }
      await command('clear');
      await command('select', 'error');
      assert.equal(await brief(first), '');
    } finally { await second.dispose(); }
  } finally { await first.dispose(); }
}

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => verify(ctx).then(
      () => console.log('PASS_DSH_SMOKE_OK'),
      error => console.error('PASS_DSH_SMOKE_FAILED', error)
    ), 2500);
    return () => clearTimeout(timer);
  });
}
