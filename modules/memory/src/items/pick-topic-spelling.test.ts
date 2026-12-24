import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';

test('it has the policy judge a topic as memory files it, in whatever case a call spells it', async () => {
  const judged = new Map<string, unknown>();

  const ctx = await startMemoryHost({
    onJudged: (operation, input) => {
      judged.set(operation, input);
    },
  });

  const fact = { ...ctx.labels, subject: 'owner' as const };

  await readDoneValue(ctx.owner.act('memory.remember', { ...fact, text: 'Runs', topic: 'Health' }));

  const moved = await readDoneValue(
    ctx.owner.act('memory.remember', { ...fact, text: 'Swims', topic: 'Sport' }),
  );

  await ctx.owner.act('memory.remember', { ...fact, text: 'Bakes', topic: 'Home' });
  await ctx.assistant.act('memory.remember', { ...fact, text: 'Naps', topic: 'HEALTH' });
  await ctx.assistant.act('memory.edit', { itemID: moved.itemID, version: 1, topic: 'health' });
  await ctx.assistant.act('memory.recall', { topic: 'health' });

  await ctx.assistant.act('memory.move-topic', {
    from: { topic: 'health', subject: 'owner' },
    to: { topic: 'HOME', subject: 'owner' },
  });

  expect([...judged]).toMatchObject([
    ['memory.remember', { topic: 'Health' }],
    ['memory.edit', { topic: 'Health' }],
    ['memory.recall', { topic: 'Health' }],
    ['memory.move-topic', { from: { topic: 'Health' }, to: { topic: 'Home' } }],
  ]);
});
