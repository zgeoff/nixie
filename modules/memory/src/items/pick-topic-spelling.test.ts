import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { readRecalled } from '../test-utils/read-recalled.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import { pickTopicSpelling } from './pick-topic-spelling.ts';

test.each([
  [
    'the spelling that a fact already has',
    'HEALTH/teeth',
    ['Food', 'Health/Teeth'],
    'Health/Teeth',
  ],
  ['the topic as typed when two spellings are held', 'health', ['Health', 'health'], 'health'],
  ['the topic as typed when no fact has it', 'health/teeth', ['Health'], 'health/teeth'],
])('it picks %s', (_title, topic, existing, expected) => {
  expect(pickTopicSpelling(topic, existing)).toBe(expected);
});

test('it has the policy judge a topic as the call spells it, and files the fact under the held spelling', async () => {
  const judged: unknown[] = [];

  const ctx = await startMemoryHost({
    onJudged: (operation, input) => {
      if (operation === 'memory.remember' || operation === 'memory.edit') {
        judged.push(input);
      }
    },
  });

  const fact = { ...ctx.labels, subject: 'owner' as const };

  await readDoneValue(
    ctx.owner.act('memory.remember', { ...fact, isSystem: true, text: 'Runs', topic: 'Health' }),
  );

  const joined = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...fact, text: 'Naps', topic: 'HEALTH' }),
  );

  const moved = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...fact, text: 'Swims', topic: 'Sport' }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: moved.itemID, version: 1, topic: 'health' }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [joined.itemID, moved.itemID] });

  expect({
    judged,
    topics: readRecalled(recalled).items.map((item) => item.topic),
  }).toStrictEqual({
    judged: expect.arrayContaining([
      expect.objectContaining({ topic: 'HEALTH' }),
      expect.objectContaining({ itemID: moved.itemID, topic: 'health' }),
    ]),
    topics: ['Health', 'Health'],
  });
});
