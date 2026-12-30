import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildLinkedMemory } from './build-linked-memory.ts';

// One memory is there, by the short ID mem_4k2p. Every other short ID names nothing.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const linked = buildLinkedMemory({
    isUser: (actor) => actor.id === 'you',
    readHasMemory: () => Promise.resolve(true),
    words: {
      resolveInput: (_schema, input) => {
        const isKnown = JSON.stringify(input) === '{"item":"mem_4k2p"}';
        const value = isKnown ? { item: 'item-1' } : input;

        return Promise.resolve({ kind: 'translated', value });
      },
      resolveOutput: () =>
        Promise.resolve({ value: { item: 'mem_4k2p' }, files: [], outside: [], modelTexts: [] }),
    },
    memory: {
      describeItem: (_wired, _action, item) => {
        const text = item.id === 'item-1' ? 'Beans like shade.' : null;

        return Promise.resolve(text);
      },
      readIsHidden: () => Promise.resolve(false),
      itemSearch: {
        encode: () => Promise.resolve({ kind: 'none', reason: 'no-encoder' }),
        read: () => Promise.resolve([]),
      },
    },
  });

  const origin = { cause: [], onlyUses: [], mayUse: () => true };

  return {
    linked,
    readResult: (actorID: string, name: string, result: string) =>
      testHost.host.writePorts((wired) => {
        const action = { ...origin, actor: { id: actorID, label: actorID } };

        return linked.readResult(wired, action, { name, outcome: 'done', result });
      }),
    describe: (actorID: string) =>
      testHost.host.writePorts((wired) => {
        const action = { ...origin, actor: { id: actorID, label: actorID } };

        return linked.describe(wired, action, { type: 'memory.item', id: 'item-1' });
      }),
  };
}

test('it gives you the words of each memory that an imported recall names, and leaves the rest as it was', async () => {
  const ctx = await setupTest();

  const result = JSON.stringify({
    items: [
      { itemID: 'mem_4k2p', version: 2, momentIDs: ['mom_7q3n'] },
      { itemID: 'mem_9x8y', version: 1 },
    ],
    next: '7',
  });

  const read = await ctx.readResult('you', 'memory.recall', result);

  expect(JSON.parse(read ?? 'null')).toStrictEqual({
    items: [
      { itemID: 'mem_4k2p', version: 2, momentIDs: ['mom_7q3n'], textNow: 'Beans like shade.' },
      { itemID: 'mem_9x8y', version: 1 },
    ],
    next: '7',
  });
});

test.each([
  ['a thread its recall', 'assistant', 'memory_recall'],
  ['you the result of another tool', 'you', 'garden_look'],
])('it gives %s as the moment keeps it', async (_name, actorID, tool) => {
  const ctx = await setupTest();

  const result = JSON.stringify({ items: [{ itemID: 'mem_4k2p', version: 2 }], after: null });

  const read = await ctx.readResult(actorID, tool, result);

  expect(read).toBe(result);
});

test('it cuts the words out of a recall alone', async () => {
  const ctx = await setupTest();

  const item = { itemID: 'mem_4k2p', version: 2 };
  const result = JSON.stringify({ items: [{ ...item, text: 'Beans' }], after: null });

  const kept = ['memory_recall', 'garden_look'].map((name) =>
    ctx.linked.cutResult({ name, outcome: 'done', result }),
  );

  expect(kept).toStrictEqual([JSON.stringify({ items: [item], after: null }), result]);
});

test('it names a memory by its short ID to you alone', async () => {
  const ctx = await setupTest();

  const described = [await ctx.describe('you'), await ctx.describe('assistant')];

  expect(described).toStrictEqual([{ shortID: 'mem_4k2p', words: 'Beans like shade.' }, null]);
});
