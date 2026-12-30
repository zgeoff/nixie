import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildMeaningEncoder } from './test-utils/build-meaning-encoder.ts';
import { readDoneValue } from './test-utils/read-done.ts';
import { readRecalled } from './test-utils/read-recalled.ts';
import { startMemoryHost } from './test-utils/start-memory-host.ts';

test('it reads the pinned instructions for a session and scrubs known secrets', async () => {
  const ctx = await startMemoryHost();

  await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Ask before watering. Greenhouse key is turnip-17-trellis.',
      subject: 'owner',
      isPinned: true,
    }),
  );

  await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'The pots are under the shelf.',
      subject: 'owner',
    }),
  );

  ctx.writeSecret('turnip-17-trellis');

  const pinned = await ctx.readPinnedContext({
    threadID: 'session-1',
    conversationThreadID: 'conversation',
    zone: 'UTC',
    newID: () => 'fence-1',
  });

  expect({
    instructions: pinned?.includes('From your memory, things you always keep in mind'),
    pinned: pinned?.includes('Ask before watering. Greenhouse key is [secret removed].'),
    unpinned: pinned?.includes('The pots are under the shelf.'),
    secret: pinned?.includes('turnip-17-trellis'),
  }).toStrictEqual({ instructions: true, pinned: true, unpinned: false, secret: false });
});

test('it keeps no item text, label or trigger in the store, and finds items again after a restart', async () => {
  const ctx = await startMemoryHost();

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Prefers oat milk in coffee',
    subject: 'owner',
    gist: 'coffee order',
    topic: 'food/drinks',
    triggers: ['flat white'],
  });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Allergic to hazelnuts',
    subject: 'owner',
  });

  const restarted = await ctx.restart();
  const found = await restarted.assistant.act('memory.recall', { query: 'coffee' });

  const stored = restarted.readStoreText();

  expect(readRecalled(found).items.map((item) => item.text)).toStrictEqual([
    'Prefers oat milk in coffee',
  ]);

  expect([
    stored.includes('oat milk'),
    stored.includes('coffee order'),
    stored.includes('food/drinks'),
    stored.includes('flat white'),
  ]).toStrictEqual([false, false, false, false]);
});

test('it opens no encoder to start, finds an item by meaning once its encode worker runs, and reuses the stored vector after a restart', async () => {
  const meaning = buildMeaningEncoder({ train: 1, railway: 1 });

  const ctx = await startMemoryHost({ encoder: meaning.encoder });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Takes the train to work',
    subject: 'owner',
  });

  const opensBeforeWorker = meaning.readOpens();

  await waitFor(async () => {
    await ctx.runWorker('search.memory-encode-search');

    expect(meaning.encoded).toContainEqual({ text: 'Takes the train to work', kind: 'document' });
  });

  const restarted = await ctx.restart();

  const recalled = await waitFor(async () => {
    await restarted.runWorker('search.memory-encode-search');

    const result = await restarted.assistant.act('memory.recall', { query: 'railway' });

    const read = readRecalled(result);

    expect(read.searchMode).toBe('hybrid');
    expect(read.fallback).toBeUndefined();

    return read;
  });

  expect({
    opensBeforeWorker,
    documents: meaning.encoded.filter((entry) => entry.kind === 'document'),
    found: recalled.items.map((item) => item.text),
    searchMode: recalled.searchMode,
    reported: ctx.reported,
  }).toStrictEqual({
    opensBeforeWorker: 0,
    documents: [{ text: 'Takes the train to work', kind: 'document' }],
    found: ['Takes the train to work'],
    searchMode: 'hybrid',
    reported: [],
  });
});

test('it finds nothing by meaning for an item forgotten before its encode worker ran', async () => {
  const meaning = buildMeaningEncoder({ train: 1, railway: 1 });

  const ctx = await startMemoryHost({ encoder: meaning.encoder });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Takes the train to work',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  await waitFor(async () => {
    await ctx.runWorker('search.memory-encode-search');

    expect(meaning.readOpens()).toBe(1);
  });

  await ctx.runWorker('search.memory-encode-search');

  const recalled = await ctx.assistant.act('memory.recall', { query: 'railway' });

  expect({
    documents: meaning.encoded.filter((entry) => entry.kind === 'document'),
    found: readRecalled(recalled).items,
    reported: ctx.reported,
  }).toStrictEqual({ documents: [], found: [], reported: [] });
});

test('it runs every memory read for the assistant under a rule that asks before what cannot be undone', async () => {
  const ctx = await startMemoryHost({ asksWhatCannotBeUndone: true });

  const results = await Promise.all([
    ctx.assistant.act('memory.recall', { query: 'library' }),
    ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
      opens: true,
      text: 'library',
      given: [],
    }),
    ctx.owner.act('memory.notices', {}),
  ]);

  expect(results.map((result) => result.kind)).toStrictEqual(['done', 'done', 'done']);
});
