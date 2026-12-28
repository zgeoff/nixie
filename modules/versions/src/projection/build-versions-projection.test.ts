import { expect, test } from 'bun:test';
import { getApplied } from '../test-utils/get-applied.ts';
import { stageGarden } from '../test-utils/stage-garden.ts';

async function setupTest() {
  const garden = await stageGarden();

  await garden.start();

  return garden;
}

test('it reads a forgotten item as forgotten, leaves it out of every list, and keeps its versions', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  await ctx.change({ kind: 'flag', id: first.item.item.id, base: 1, name: 'watered', on: true });
  await ctx.erase({ subject: first.item.item });

  const read = await ctx.read(first.item.item.id);
  const all = await ctx.list({ state: 'any' });
  const flagged = await ctx.list({ state: 'any', flag: 'watered' });

  expect({ read, all, flagged }).toStrictEqual({
    read: {
      read: { kind: 'forgotten' },
      history: [
        {
          version: 1,
          eventID: first.item.eventID,
          atMs: 0,
          actorID: ctx.ownerID,
          isForgotten: true,
        },
      ],
    },
    all: [],
    flagged: [],
  });
});

test('it answers missing for an edit of a forgotten item', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  await ctx.erase({ subject: first.item.item });

  const edit = await ctx.change({
    kind: 'edit',
    id: first.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  expect(edit).toStrictEqual({ kind: 'missing' });
});

test('it reads an erased older version as forgotten and keeps the current version readable', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  await ctx.change({
    kind: 'edit',
    id: first.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  await ctx.erase({ eventID: first.item.eventID });

  const older = await ctx.read(first.item.item.id, 1);
  const current = await ctx.read(first.item.item.id);

  expect({ older: older.read, current: current.read.kind }).toStrictEqual({
    older: { kind: 'forgotten' },
    current: 'found',
  });
});

test('it rebuilds the same rows from the log after edits, flags, an undo and a forget', async () => {
  const ctx = await setupTest();

  const herbsResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const herbs = getApplied(herbsResult);

  const rosesResult = await ctx.change({
    kind: 'write',
    body: { name: 'roses', plants: ['rose'] },
  });

  const roses = getApplied(rosesResult);

  await ctx.change({
    kind: 'edit',
    id: herbs.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  await ctx.change({ kind: 'flag', id: herbs.item.item.id, base: 2, name: 'shaded', on: true });

  const retireResult = await ctx.change({ kind: 'retire', id: roses.item.item.id, base: 1 });

  const retired = getApplied(retireResult);

  await ctx.change({ kind: 'undo', changeID: retired.changeID });
  await ctx.erase({ subject: roses.item.item });

  const live = await ctx.readTables();

  await ctx.restart();

  const rebuilt = await ctx.readTables();

  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds the same rows after an older version is erased and the item edited again', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  await ctx.change({
    kind: 'edit',
    id: first.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  await ctx.erase({ eventID: first.item.eventID });
  await ctx.change({ kind: 'flag', id: first.item.item.id, base: 2, name: 'watered', on: true });

  const live = await ctx.readTables();

  await ctx.restart();

  const rebuilt = await ctx.readTables();

  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds a forgotten item as forgotten', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  await ctx.change({
    kind: 'edit',
    id: first.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  await ctx.erase({ subject: first.item.item });
  await ctx.restart();

  const read = await ctx.read(first.item.item.id);

  expect(read).toStrictEqual({
    read: { kind: 'forgotten' },
    history: [
      { version: 1, eventID: first.item.eventID, atMs: 0, actorID: ctx.ownerID, isForgotten: true },
      { version: 2, eventID: expect.any(String), atMs: 0, actorID: ctx.ownerID, isForgotten: true },
    ],
  });
});

test('it keeps no body text in its tables', async () => {
  const ctx = await setupTest();

  await ctx.change({
    kind: 'write',
    body: { name: 'herbs by the kiln', plants: ['lemon verbena'] },
  });

  const rows = await ctx.readTables();

  const stored = JSON.stringify(rows);

  expect([stored.includes('kiln'), stored.includes('verbena')]).toStrictEqual([false, false]);
});
