import { expect, mock, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { buildReminderSetTool } from '@heynixie/reminders';
import { buildReminderToolCall, startTestReminders } from '@heynixie/reminders/test-utils';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildMockProvenance } from '../test-utils/build-mock-provenance';
import { buildStubEncoder } from '../test-utils/build-stub-encoder';
import { createMemoryItem } from '../test-utils/create-memory-item';
import { readItemShortID } from '../test-utils/read-item-short-id';
import { startTestMemory } from '../test-utils/start-test-memory';
import { buildRelatedMemoryLookup } from './build-related-memory-lookup';

async function setupTest() {
  const memory = await startTestMemory({
    semanticSearch: {
      encoder: buildStubEncoder([['tomatoes', 'greenhouse'], ['piano']]),
      onError: mock<(error: unknown) => void>(),
    },
  });

  const reminders = await startTestReminders();

  const set = buildReminderSetTool({
    ...reminders.reminders,
    relatedMemory: buildRelatedMemoryLookup(() => memory.store, mock<RelatedMemoryLookup['log']>()),
  });

  return {
    memory,
    remember: async (text: string) => {
      const item = await createMemoryItem(memory.store, { text });

      return { ...item, shortID: await readItemShortID(memory.log, item.itemID) };
    },
    runSet: async (input: JSONObject) => {
      await memory.store.waitForSemanticIndex();

      return set.run(buildReminderToolCall('reminder.set', input), buildMockToolContext());
    },
  };
}

test('#buildRelatedMemoryLookup sets a reminder and returns the active memory item that its text matches', async () => {
  const ctx = await setupTest();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');

  await ctx.remember('The piano is tuned in spring');

  const outcome = await ctx.runSet({
    name: 'Tomatoes',
    note: 'Water the greenhouse tomatoes.',
    trigger: { at: '2027-03-10T08:00:00Z' },
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
      related: [{ shortID: tomatoes.shortID, text: 'The tomatoes live in the greenhouse' }],
    },
    record: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});

test('#buildRelatedMemoryLookup sets a reminder with no related field when no memory item matches', async () => {
  const ctx = await setupTest();

  await ctx.remember('The piano is tuned in spring');

  const outcome = await ctx.runSet({
    name: 'Tomatoes',
    note: 'Water the greenhouse tomatoes.',
    trigger: { at: '2027-03-10T08:00:00Z' },
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});

test('#buildRelatedMemoryLookup sets a reminder with no related field when the only match is retired', async () => {
  const ctx = await setupTest();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');

  await ctx.memory.store.retire({ target: tomatoes, provenance: buildMockProvenance() });

  const outcome = await ctx.runSet({
    name: 'Tomatoes',
    note: 'Water the greenhouse tomatoes.',
    trigger: { at: '2027-03-10T08:00:00Z' },
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});
