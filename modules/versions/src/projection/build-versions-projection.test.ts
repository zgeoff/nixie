import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import type { GardenTables } from '../test-utils/build-garden.ts';
import { getApplied } from '../test-utils/get-applied.ts';
import { stageGarden } from '../test-utils/stage-garden.ts';
import { versioned } from '../versioned.ts';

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

test('it drops a flag that the item type does not declare from the history it rebuilds, erased events included', async () => {
  const ctx = await stageGarden([
    {
      eventID: 'event-write',
      atMs: 1000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-written',
      subject: { type: 'garden.bed', id: 'bed-herbs' },
      clear: { versions: { change: 'write', version: 1, flags: ['watered', 'frosted'] } },
      shortID: 'b7k2',
      content: { kind: 'present', payload: { body: { name: 'herbs', plants: ['basil'] } } },
    },
    {
      eventID: 'event-flag',
      atMs: 2000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-flagged',
      subject: { type: 'garden.bed', id: 'bed-herbs' },
      clear: { versions: { change: 'flag', version: 1, flag: 'frosted', on: true } },
      content: { kind: 'present', payload: {} },
    },
    {
      eventID: 'event-unflag-erased',
      atMs: 3000,
      actorID: 'actor-gardener',
      kind: 'garden.bed-flagged',
      subject: { type: 'garden.bed', id: 'bed-herbs' },
      clear: { versions: { change: 'flag', version: 1, flag: 'frosted', on: false } },
      content: { kind: 'erased', erasedAtMs: 4000 },
    },
  ]);

  await ctx.start();

  const [items, , changes, flags] = await ctx.readTables();

  expect({
    changedAtMs: items?.map((item) => item['changed_at_ms']),
    changes: changes?.map((change) => change['change_id']),
    flags,
  }).toStrictEqual({
    changedAtMs: [1000],
    changes: ['event-write'],
    flags: [{ item_id: 'bed-herbs', flag: 'watered' }],
  });
});

test('it drops a flag that the item type does not declare as the change lands', async () => {
  const writer = versioned<GardenTables>()({
    owner: 'garden',
    type: 'bed',
    body: z.object({ name: z.string() }),
    flags: ['frosted'],
    undo: false,
  });

  const declared = versioned<GardenTables>()({
    owner: 'garden',
    type: 'bed',
    body: z.object({ name: z.string() }),
    undo: false,
  });

  const feature = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: declared.migrations,
  }).feature({ operations: {}, projections: [declared.projection] });

  const testHost = await startTestHost({ features: [feature] });

  const written = await testHost.write(feature, (tx) =>
    writer.write(tx, { name: 'herbs' }, { flags: ['frosted'] }),
  );

  const item = getApplied(written).item.item;

  await testHost.clock.advance(1000);

  await testHost.write(feature, (tx) =>
    writer.flag(tx, item, { base: 1, name: 'frosted', on: true }),
  );

  const rows = await testHost.read(feature, async (tx) => ({
    items: await tx.db.selectFrom('garden_bed_items').select('changed_at_ms').execute(),
    changes: await tx.db.selectFrom('garden_bed_changes').select('kind').execute(),
    flags: await tx.db.selectFrom('garden_bed_flags').selectAll().execute(),
  }));

  expect(rows).toStrictEqual({
    items: [{ changed_at_ms: 0 }],
    changes: [{ kind: 'write' }],
    flags: [],
  });
});
