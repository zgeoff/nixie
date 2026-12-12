import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { createMemoryItem } from '../test-utils/create-memory-item';
import { startTestMemory } from '../test-utils/start-test-memory';
import { buildHostMemory } from './build-host-memory';

async function setupTest() {
  const memory = await startTestMemory();

  return { memory, host: buildHostMemory(memory.store) };
}

test('it edits an item as a new version of yours, and keeps the old one in its history', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Likes jaz', origin: 'task' });
  const ref = await ctx.host.edit(item, 'Likes jazz');
  const history = await ctx.memory.store.readHistory(item.itemID);

  expect(ref).toStrictEqual({ itemID: item.itemID, version: 2 });

  expect(history?.versions).toMatchObject([
    { version: 1, change: 'created', origin: 'task', text: 'Likes jaz' },
    { version: 2, change: 'edited', origin: 'owner', source: 'owner', text: 'Likes jazz' },
  ]);
});

test('it retires an item as your own change', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Lives in Lisbon' });
  const ref = await ctx.host.retire(item);
  const history = await ctx.memory.store.readHistory(item.itemID);

  expect(ref).toStrictEqual({ itemID: item.itemID, version: 2 });

  expect(history).toMatchObject({
    state: 'retired',
    versions: [
      { version: 1, change: 'created', state: 'active' },
      { version: 2, change: 'retired', state: 'retired', origin: 'owner', source: 'owner' },
    ],
  });
});

test('it restores a retired item as your own change', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Lives in Lisbon' });

  const retired = await ctx.memory.store.retire({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const ref = await ctx.host.restore(retired);
  const history = await ctx.memory.store.readHistory(item.itemID);

  expect(ref).toStrictEqual({ itemID: item.itemID, version: 3 });

  expect(history).toMatchObject({
    state: 'active',
    versions: [
      { version: 1 },
      { version: 2, change: 'retired' },
      { version: 3, change: 'restored', state: 'active', origin: 'owner', source: 'owner' },
    ],
  });
});

test('it pins an item into the pinned core', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Is allergic to peanuts' });

  await ctx.host.pin(item.itemID, true);

  const core = await ctx.memory.store.readPinnedCore();

  expect(core.map((entry) => entry.itemID)).toStrictEqual([item.itemID]);
});

test('it forgets an item for good as your own change, and reports the forgotten record', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'The gate code is 4417' });
  const forgotten = await ctx.host.forget(item);
  const history = await ctx.memory.store.readHistory(item.itemID);
  const records = await readRecords(ctx.memory.log, { afterSequence: 0 });

  expect(forgotten).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    forgottenSequence: records.at(-1)?.record.sequence ?? null,
  });

  expect(history).toMatchObject({ state: 'forgotten', versions: [{ status: 'shredded' }] });

  expect(records.map((entry) => entry.record.kind)).toStrictEqual([
    'memory.version_added',
    'memory.version_keyed',
    'erasure.started',
    'erasure.finished',
  ]);
});

test('it forgets every item for good as your own change, and reports the forgotten record', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Parks on the north side' });
  const forgotten = await ctx.host.forgetAll();
  const records = await readRecords(ctx.memory.log, { afterSequence: 0 });

  expect(forgotten).toStrictEqual({
    deleted: [item.itemID],
    pending: [],
    forgottenSequence: records.at(-1)?.record.sequence ?? null,
  });

  expect(records.map((entry) => entry.record)).toMatchObject([
    { kind: 'memory.version_added' },
    { kind: 'memory.version_keyed' },
    { kind: 'erasure.started', contentSource: null, thread: null },
    { kind: 'erasure.finished' },
  ]);
});
