import { expect, test } from 'bun:test';
import { buildGarden } from '../test-utils/build-garden.ts';
import { getApplied } from '../test-utils/get-applied.ts';
import { getImportRecords } from '../test-utils/get-import-records.ts';
import { stageGarden } from '../test-utils/stage-garden.ts';
import { buildImportRecords } from './build-import-records.ts';

function setupTest() {
  return stageGarden();
}

test('it keeps the source item ID, short ID, version numbers, times and actors of an item whose versions 1 and 2 the source removed', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 3,
    versions: [
      {
        eventID: 'event-source-3',
        atMs: 3000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil'] } },
      },
      {
        eventID: 'event-source-4',
        atMs: 4000,
        actorID: 'actor-helper',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil', 'mint'] } },
      },
    ],
    flags: [{ eventID: 'event-source-flag', atMs: 4500, actorID: 'actor-helper', name: 'watered' }],
    retired: null,
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const read = await ctx.read('bed-from-source');

  expect(read).toStrictEqual({
    read: {
      kind: 'found',
      item: {
        item: { type: 'garden.bed', id: 'bed-from-source' },
        shortID: 'b7k2',
        version: 4,
        firstVersion: 3,
        state: 'active',
        flags: ['watered'],
        atMs: 4000,
        actorID: 'actor-helper',
        eventID: 'event-source-4',
        body: { name: 'herbs', plants: ['basil', 'mint'] },
      },
    },
    history: [
      {
        version: 3,
        eventID: 'event-source-3',
        atMs: 3000,
        actorID: 'actor-gardener',
        isForgotten: false,
      },
      {
        version: 4,
        eventID: 'event-source-4',
        atMs: 4000,
        actorID: 'actor-helper',
        isForgotten: false,
      },
    ],
  });
});

test('it reads a version the source removed before the import as missing', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 3,
    versions: [
      {
        eventID: 'event-source-3',
        atMs: 3000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil'] } },
      },
    ],
    flags: [],
    retired: null,
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const removed = await ctx.read('bed-from-source', 2);

  expect(removed.read).toStrictEqual({ kind: 'missing' });
});

test('it reads a version the source had erased as forgotten, and the item from its later version', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 2,
    versions: [
      {
        eventID: 'event-source-2',
        atMs: 2000,
        actorID: 'actor-gardener',
        content: { kind: 'erased', erasedAtMs: 2500 },
      },
      {
        eventID: 'event-source-3',
        atMs: 3000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['mint'] } },
      },
    ],
    flags: [],
    retired: null,
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const erased = await ctx.read('bed-from-source', 2);
  const current = await ctx.read('bed-from-source');

  expect({ erased: erased.read, current: current.read.kind }).toStrictEqual({
    erased: { kind: 'forgotten' },
    current: 'found',
  });
});

test('it continues an imported item at the version after its last', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 7,
    versions: [
      {
        eventID: 'event-source-7',
        atMs: 7000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil'] } },
      },
    ],
    flags: [],
    retired: null,
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const edited = await ctx.change({
    kind: 'edit',
    id: 'bed-from-source',
    base: 7,
    body: { name: 'herbs', plants: ['mint'] },
  });

  expect(edited).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: {
      item: { type: 'garden.bed', id: 'bed-from-source' },
      shortID: 'b7k2',
      version: 8,
      firstVersion: 7,
      state: 'active',
      flags: [],
      atMs: 0,
      actorID: 'owner',
      eventID: expect.any(String),
      body: { name: 'herbs', plants: ['mint'] },
    },
  });
});

test('it undoes the first edit after an import back to the imported body', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 7,
    versions: [
      {
        eventID: 'event-source-7',
        atMs: 7000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil'] } },
      },
    ],
    flags: [],
    retired: null,
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const editResult = await ctx.change({
    kind: 'edit',
    id: 'bed-from-source',
    base: 7,
    body: { name: 'herbs', plants: ['mint'] },
  });

  const edited = getApplied(editResult);

  const undone = await ctx.change({ kind: 'undo', changeID: edited.changeID });

  expect(undone).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: {
      ...edited.item,
      version: 9,
      eventID: expect.any(String),
      body: { name: 'herbs', plants: ['basil'] },
    },
  });
});

test('it imports a retired item whose history the feature check would refuse today', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 2,
    versions: [
      {
        eventID: 'event-source-2',
        atMs: 2000,
        actorID: 'actor-gardener',
        content: {
          kind: 'present',
          body: { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] },
        },
      },
    ],
    flags: [],
    retired: { eventID: 'event-source-retired', atMs: 2600, actorID: 'actor-gardener' },
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const read = await ctx.read('bed-from-source');

  expect(read.read).toStrictEqual({
    kind: 'found',
    item: {
      item: { type: 'garden.bed', id: 'bed-from-source' },
      shortID: 'b7k2',
      version: 2,
      firstVersion: 2,
      state: 'retired',
      flags: [],
      atMs: 2000,
      actorID: 'actor-gardener',
      eventID: 'event-source-2',
      body: { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] },
    },
  });
});

test('it rebuilds the same rows for an imported item that starts past version 1 and lost a version', async () => {
  const ctx = await setupTest();

  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 5,
    versions: [
      {
        eventID: 'event-source-5',
        atMs: 5000,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: ['basil'] } },
      },
      {
        eventID: 'event-source-6',
        atMs: 6000,
        actorID: 'actor-gardener',
        content: { kind: 'erased', erasedAtMs: null },
      },
      {
        eventID: 'event-source-7',
        atMs: 7000,
        actorID: 'actor-helper',
        content: { kind: 'present', body: { name: 'herbs', plants: ['thyme'] } },
      },
    ],
    flags: [{ eventID: 'event-source-flag', atMs: 7100, actorID: 'actor-helper', name: 'watered' }],
    retired: { eventID: 'event-source-retired', atMs: 7200, actorID: 'actor-helper' },
  });

  await ctx.importRecords(getImportRecords(built));
  await ctx.start();

  const live = await ctx.readTables();

  await ctx.restart();

  const rebuilt = await ctx.readTables();

  expect(rebuilt).toStrictEqual(live);
});

test('it refuses to build an import that starts below version 1', () => {
  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 0,
    versions: [
      {
        eventID: 'event-source-0',
        atMs: 0,
        actorID: 'actor-gardener',
        content: { kind: 'present', body: { name: 'herbs', plants: [] } },
      },
    ],
    flags: [],
    retired: null,
  });

  expect(built).toStrictEqual({
    kind: 'invalid',
    eventID: 'event-source-0',
    detail: 'an imported item starts at a whole version of 1 or more',
  });
});

test('it refuses to build an import with a body its schema refuses, naming the event', () => {
  const built = buildImportRecords(buildGarden().beds, {
    itemID: 'bed-from-source',
    shortID: 'b7k2',
    firstVersion: 4,
    versions: [
      {
        eventID: 'event-source-4',
        atMs: 4000,
        actorID: 'actor-gardener',
        content: {
          kind: 'present',
          body: { name: 'a bed whose name runs past forty characters', plants: [] },
        },
      },
    ],
    flags: [],
    retired: null,
  });

  expect(built).toStrictEqual({
    kind: 'invalid',
    eventID: 'event-source-4',
    detail: expect.stringMatching(/schema/u),
  });
});
