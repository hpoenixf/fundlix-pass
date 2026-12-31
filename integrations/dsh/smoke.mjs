// Test-only overlay for a disposable DSH Web profile. Never starts a model turn.
import assert from 'node:assert/strict';

export const name = 'pass-smoke';
export const inject = ['agents', 'tools', 'commands', 'systemPrompt', 'agentPresets'];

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
      // Match DSH assembleContextFor(agent), including the active preset's scope.
      const context = ({ agent }) => ({ agent, session: agent.session, scope: agent,
        modelSelection: { model: 'fixture' } });
      const text = assembly => assembly.contexts.find(row => row.name === 'fundlix-pass:briefing')?.text ?? '';
      const brief = async handle => text(await ctx.systemPrompt.assemble(context(handle)));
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
        const preset = async id => {
          assert.equal(await ctx.agentPresets.select(first.agent, id), id);
          assert.equal(ctx.agentPresets.composedPreset(first.agent.ctx), id);
        };
        await preset('standard');
        for (const operation of ['revoke', 'clear', 'lock', 'rotate']) {
          code = (await command('request')).match(/[a-f0-9]{32}/)[0];
          terminal('share');
          assert.equal(await brief(first), '');
          await command('select', 'error', second);
          assert.doesNotMatch(await command('select'), /纸鸢/);
          assert.doesNotMatch(await command('status'), /纸鸢/);
          const accepted = await ctx.systemPrompt.assemble(context(first));
          assert.match(text(accepted), /纸鸢/);
          assert.doesNotMatch(text(accepted), /never-share-this-fixture/);
          assert.equal(await brief(second), '');
          if (operation === 'revoke') {
            for (const id of ['chat', 'minimal']) {
              await preset(id);
              assert.equal(await brief(first), '');
              assert.equal(text(ctx.systemPrompt.refreshContext(accepted, context(first))), '');
            }
            await preset('standard');
            assert.match(await brief(first), /纸鸢/);
          }
          if (operation === 'clear') assert.match(await command('clear'), /已撤销/);
          else terminal(operation);
          assert.equal(text(ctx.systemPrompt.refreshContext(accepted, context(first))), '');
          assert.equal(await brief(first), '');
          await command('select', 'error');
        }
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
