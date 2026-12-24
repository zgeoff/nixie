import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import { pickTopicSpelling } from './pick-topic-spelling.ts';

test.each([
  [
    'the held spelling of the whole topic',
    'health/TEETH',
    ['Health', 'health/Teeth'],
    'health/Teeth',
  ],
  ['the held spelling of the first part', 'health/teeth', ['Health'], 'Health/teeth'],
  ['the first part of a longer topic', 'health/teeth', ['Health/Sleep'], 'Health/teeth'],
  [
    'a first part typed as one of two spellings',
    'health/teeth',
    ['Health', 'health'],
    'health/teeth',
  ],
  ['the topic as typed when none is held', 'Healthy/Teeth', ['Health'], 'Healthy/Teeth'],
])('it picks %s', (_title, topic, existing, expected) => {
  expect(pickTopicSpelling(topic, existing)).toBe(expected);
});

test('it has the policy judge a topic as memory files it, in whatever case a call spells it', async () => {
  const judged = new Map<string, readonly [string, unknown]>();

  const ctx = await startMemoryHost({
    onJudged: (operation, input) => {
      judged.set(JSON.stringify([operation, input]), [operation, input]);
    },
  });

  const fact = { ...ctx.labels, subject: 'owner' as const };

  await readDoneValue(ctx.owner.act('memory.remember', { ...fact, text: 'Runs', topic: 'Health' }));

  const moved = await readDoneValue(
    ctx.owner.act('memory.remember', { ...fact, text: 'Swims', topic: 'Sport' }),
  );

  await ctx.owner.act('memory.remember', { ...fact, text: 'Bakes', topic: 'Home' });
  await ctx.assistant.act('memory.remember', { ...fact, text: 'Naps', topic: 'HEALTH' });
  await ctx.assistant.act('memory.remember', { ...fact, text: 'Flosses', topic: 'health/teeth' });
  await ctx.assistant.act('memory.edit', { itemID: moved.itemID, version: 1, topic: 'health' });
  await ctx.assistant.act('memory.recall', { topic: 'health' });

  await ctx.assistant.act('memory.move-topic', {
    from: { topic: 'health', subject: 'owner' },
    to: { topic: 'HOME', subject: 'owner' },
  });

  expect([...judged.values()].slice(3)).toMatchObject([
    ['memory.remember', { topic: 'Health' }],
    ['memory.remember', { topic: 'Health/teeth' }],
    ['memory.edit', { topic: 'Health' }],
    ['memory.recall', { topic: 'Health' }],
    ['memory.move-topic', { from: { topic: 'Health' }, to: { topic: 'Home' } }],
  ]);
});
