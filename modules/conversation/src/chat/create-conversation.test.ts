import { expect, test } from 'bun:test';
import { startTalkHost } from '../test-utils/start-talk-host.ts';

test('it asks for a summary in the words that the distribution gives', async () => {
  const ctx = await startTalkHost({
    renderCompaction: (_wired, _threadID, summary) =>
      Promise.resolve(`Sum up the garden in ${String(summary.words)} words.`),
  });

  // Nearly the whole of the test model's window, so the next turn starts with a summary.
  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 190_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'They said hi.' },
    { text: 'Hello again.' },
  );

  await ctx.post('Hi.');
  await ctx.settle();
  await ctx.post('Hi again.');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests[1]?.messages.at(-1))).toMatch(
    /Sum up the garden in \d+ words\./u,
  );
});
