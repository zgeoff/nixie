import { expect, test } from 'bun:test';
import { createSearch } from '@heynixie/search';
import { waitFor } from '@zgeoff/testing';
import { MEMORY_ASSISTANT_REACH } from './constants.ts';
import { memory } from './memory.ts';
import { MEMORY_PHRASES_OWNER, MEMORY_SEARCH_OWNER } from './search/memory-search-owner.ts';
import { buildMeaningEncoder } from './test-utils/build-meaning-encoder.ts';
import { buildWordIndex } from './test-utils/build-word-index.ts';
import { readDone, readDoneValue } from './test-utils/read-done.ts';
import { startMemoryHost } from './test-utils/start-memory-host.ts';

test('it keeps no item text, label or trigger in the store, and finds items again after a restart', async () => {
  const ctx = await startMemoryHost();

  await ctx.owner.act('memory.remember', {
    text: 'Prefers oat milk in coffee',
    subject: 'owner',
    gist: 'coffee order',
    topic: 'food/drinks',
    triggers: ['flat white'],
  });

  await ctx.owner.act('memory.remember', { text: 'Allergic to hazelnuts', subject: 'owner' });

  const restarted = await ctx.restart();
  const found = await restarted.assistant.act('memory.recall', { query: 'coffee' });

  const stored = restarted.readStoreText();

  expect(readDone(found).items.map((item) => item.text)).toStrictEqual([
    'Prefers oat milk in coffee',
  ]);

  expect([
    stored.includes('oat milk'),
    stored.includes('coffee order'),
    stored.includes('food/drinks'),
    stored.includes('flat white'),
  ]).toStrictEqual([false, false, false, false]);
});

test('it gives the assistant no tool that forgets, lists notices or undoes', () => {
  expect(MEMORY_ASSISTANT_REACH).not.toIncludeAnyMembers([
    'memory.forget',
    'memory.notices',
    'memory.undo',
    'memory.context',
  ]);
});

test('it gives each operation the assistant reaches a unique tool name', () => {
  const search = createSearch({
    owners: [MEMORY_SEARCH_OWNER, MEMORY_PHRASES_OWNER],
    openKeywordIndex: buildWordIndex,
    encoder: null,
    report: () => {},
  });

  const feature = memory({
    search: search.for('memory'),
    phrases: search.for('memory', 'phrases'),
    isOwner: () => true,
  });

  const toolNames = MEMORY_ASSISTANT_REACH.map((name) => feature.operations[name]?.toolName);

  expect(toolNames).toStrictEqual([
    'memory_remember',
    'memory_edit',
    'memory_recall',
    'memory_retire',
    'memory_restore',
    'memory_pin',
  ]);
});

test('it opens no encoder to start, finds an item by meaning once its encode worker runs, and reuses the stored vector after a restart', async () => {
  const meaning = buildMeaningEncoder({ train: 1, railway: 1 });

  const ctx = await startMemoryHost({ encoder: meaning.encoder });

  await ctx.owner.act('memory.remember', { text: 'Takes the train to work', subject: 'owner' });

  const opensBeforeWorker = meaning.readOpens();

  await waitFor(async () => {
    await ctx.runWorker('memory.encode-search');

    expect(meaning.encoded).toContainEqual({ text: 'Takes the train to work', kind: 'document' });
  });

  const restarted = await ctx.restart();

  const recalled = await waitFor(async () => {
    await restarted.runWorker('memory.encode-search');

    const read = await readDoneValue(
      restarted.assistant.act('memory.recall', { query: 'railway' }),
    );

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
    ctx.owner.act('memory.remember', { text: 'Takes the train to work', subject: 'owner' }),
  );

  await ctx.owner.act('memory.forget', { item: written.itemID, version: 1 });

  await waitFor(async () => {
    await ctx.runWorker('memory.encode-search');

    expect(meaning.readOpens()).toBe(1);
  });

  await ctx.runWorker('memory.encode-search');

  const recalled = await readDoneValue(ctx.assistant.act('memory.recall', { query: 'railway' }));

  expect({
    documents: meaning.encoded.filter((entry) => entry.kind === 'document'),
    found: recalled.items,
    reported: ctx.reported,
  }).toStrictEqual({ documents: [], found: [], reported: [] });
});

test('it runs every memory read for the assistant under a rule that asks before what cannot be undone', async () => {
  const ctx = await startMemoryHost({ asksWhatCannotBeUndone: true });

  const results = await Promise.all([
    ctx.assistant.act('memory.recall', { query: 'library' }),
    ctx.assistant.act('memory.context', { threadID: 'thread-1', text: 'library', given: [] }),
    ctx.owner.act('memory.notices', {}),
  ]);

  expect(results.map((result) => result.kind)).toStrictEqual(['done', 'done', 'done']);
});
