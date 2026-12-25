import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { startTalkHost } from '../test-utils/start-talk-host.ts';

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  );

  expect(sources).toContain('create-conversation.ts');

  // The time library names 2 of its fields schedule and scheduledFor, which name no sender.
  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) =>
      !/reminder|(?!\bschedule: \{|\bscheduledFor\b)schedul|notebook|garden|task|\bv1\b/iu.test(
        text,
      ),
  );
});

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
