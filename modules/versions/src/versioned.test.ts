import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { buildClosedUndoBeds } from './test-utils/build-garden.ts';
import { getApplied } from './test-utils/get-applied.ts';
import { startGarden } from './test-utils/start-garden.ts';
import type { VersionsTables } from './types.ts';
import type { TablesCheck } from './versioned.ts';
import { versioned } from './versioned.ts';

function setupTest() {
  return startGarden();
}

test('it writes a new item at version 1 with a short ID, and returns its body', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(1000);

  const written = await ctx.write((tx) => ctx.beds.write(tx, { name: 'herbs', plants: ['basil'] }));

  expect(written).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: {
      item: { type: 'garden.bed', id: expect.any(String) },
      shortID: expect.stringMatching(/^bed_/u),
      version: 1,
      firstVersion: 1,
      state: 'active',
      flags: [],
      atMs: 1000,
      actorID: 'system/garden',
      eventID: expect.any(String),
      body: { name: 'herbs', plants: ['basil'] },
    },
  });
});

test('it writes and reads an item through the operations of the feature that owns it', async () => {
  const ctx = await setupTest();
  const written = await ctx.change({ kind: 'write', body: { name: 'herbs', plants: ['basil'] } });

  const applied = getApplied(written);

  const read = await ctx.read((tx) => ctx.beds.read(tx, applied.item.item));

  expect(read).toStrictEqual({
    kind: 'found',
    item: { ...applied.item, actorID: 'owner' },
  });
});

test('it reads an older version of an edited item by its number', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const older = await ctx.read((tx) => ctx.beds.read(tx, first.item.item, 1));

  expect(older).toStrictEqual({ kind: 'found', item: first.item });
});

test('it keeps every version of an edited item in its history, oldest first', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  ctx.clock.advance(2000);

  await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const history = await ctx.read((tx) => ctx.beds.history(tx, first.item.item));

  expect(history).toStrictEqual([
    {
      version: 1,
      eventID: first.item.eventID,
      atMs: 0,
      actorID: 'system/garden',
      isForgotten: false,
    },
    {
      version: 2,
      eventID: expect.any(String),
      atMs: 2000,
      actorID: 'system/garden',
      isForgotten: false,
    },
  ]);
});

test('it answers stale with the current version for an edit from an older version, and records no change', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const stale = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['thyme'] } }),
  );

  const changes = await ctx.read((tx) => ctx.beds.changes(tx, first.item.item));

  expect({ stale, changes: changes.length }).toStrictEqual({
    stale: { kind: 'stale', current: 2 },
    changes: 2,
  });
});

test('it applies one of two edits made from the same version and answers the other as stale', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const results = await Promise.all(
    ['mint', 'thyme'].map((plant) =>
      ctx.write((tx) =>
        ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: [plant] } }),
      ),
    ),
  );

  expect(results.map((result) => result.kind).toSorted()).toStrictEqual(['applied', 'stale']);
});

test('it answers unchanged for an edit to the same body with its keys in another order', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const unchanged = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { plants: ['basil'], name: 'herbs' } }),
  );

  expect(unchanged).toStrictEqual({ kind: 'unchanged', item: first.item });
});

test('it answers unchanged for an edit that adds only a key the body schema strips', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const body = { name: 'herbs', plants: ['basil'], colour: 'green' };

  const unchanged = await ctx.write((tx) => ctx.beds.edit(tx, first.item.item, { base: 1, body }));

  expect(unchanged).toStrictEqual({ kind: 'unchanged', item: first.item });
});

test('it refuses a write whose body its schema refuses, and seals nothing', async () => {
  const ctx = await setupTest();

  const refused = await ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'a bed whose name runs past forty characters', plants: [] }),
  );

  const listed = await ctx.read((tx) => ctx.beds.list(tx, { state: 'any' }));

  expect({ refused, listed }).toStrictEqual({
    refused: { kind: 'refused', code: 'invalid-body', message: expect.any(String) },
    listed: [],
  });
});

test('it refuses an edit whose body its schema refuses, and keeps the version', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const refused = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, {
      base: 1,
      body: { name: 'a bed whose name runs past forty characters', plants: [] },
    }),
  );

  const current = await ctx.read((tx) => ctx.beds.read(tx, first.item.item));

  expect({ refused, current }).toStrictEqual({
    refused: { kind: 'refused', code: 'invalid-body', message: expect.any(String) },
    current: { kind: 'found', item: first.item },
  });
});

test('it answers missing for a change to an item that does not exist', async () => {
  const ctx = await setupTest();

  const missing = await ctx.write((tx) =>
    ctx.beds.retire(tx, { type: 'garden.bed', id: 'no-such-bed' }, 1),
  );

  expect(missing).toStrictEqual({ kind: 'missing' });
});

test('it refuses a write that the feature check refuses, and appends nothing', async () => {
  const ctx = await setupTest();

  const refused = await ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] }),
  );

  const listed = await ctx.read((tx) => ctx.beds.list(tx, { state: 'any' }));

  expect({ refused, listed }).toStrictEqual({
    refused: { kind: 'refused', code: 'too-many-plants', message: 'a bed holds at most 3 plants' },
    listed: [],
  });
});

test('it refuses an edit that the feature check refuses, and keeps the version', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const refused = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, {
      base: 1,
      body: { name: 'herbs', plants: ['bean', 'pea', 'leek', 'kale'] },
    }),
  );

  const current = await ctx.read((tx) => ctx.beds.read(tx, first.item.item));

  expect({ refused, current }).toStrictEqual({
    refused: { kind: 'refused', code: 'too-many-plants', message: 'a bed holds at most 3 plants' },
    current: { kind: 'found', item: first.item },
  });
});

test('it shows the feature check a retired item as retired, so the check can refuse a flag on it', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));

  const refused = await ctx.write((tx) =>
    ctx.beds.flag(tx, first.item.item, { base: 1, name: 'watered', on: true }),
  );

  expect(refused).toStrictEqual({
    kind: 'refused',
    code: 'retired-bed',
    message: 'a retired bed takes no flags',
  });
});

test('it leaves a retired item out of the default list and lists it when asked for retired items', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));

  const lists = await ctx.read(async (tx) => {
    const active = await ctx.beds.list(tx);
    const retired = await ctx.beds.list(tx, { state: 'retired' });

    return { active, retired: retired.map((head) => head.item.id) };
  });

  expect(lists).toStrictEqual({ active: [], retired: [first.item.item.id] });
});

test('it lists a restored item again', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));
  await ctx.write((tx) => ctx.beds.restore(tx, first.item.item, 1));

  const heads = await ctx.read((tx) => ctx.beds.list(tx));

  expect(heads.map((head) => head.item.id)).toStrictEqual([first.item.item.id]);
});

test('it lists the place in the log of the last change, which grows though the clock is set back', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(5000);

  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  ctx.clock.setBack(4000);

  const second = await ctx.seed.bed({ name: 'roses', plants: ['rugosa'] });
  const written = await ctx.read((tx) => ctx.beds.list(tx));

  await ctx.write((tx) =>
    ctx.beds.flag(tx, first.item.item, { base: 1, name: 'watered', on: true }),
  );

  const flagged = await ctx.read((tx) => ctx.beds.list(tx));

  const readOrder = (heads: typeof written) =>
    heads.toSorted((left, right) => left.changedSeq - right.changedSeq).map((head) => head.item.id);

  expect({ written: readOrder(written), flagged: readOrder(flagged) }).toStrictEqual({
    written: [first.item.item.id, second.item.item.id],
    flagged: [second.item.item.id, first.item.item.id],
  });
});

test('it answers unchanged for a retire of a retired item, and records no change', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));

  const repeat = await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));
  const changes = await ctx.read((tx) => ctx.beds.changes(tx, first.item.item));

  expect({ repeat, changes: changes.length }).toStrictEqual({
    repeat: { kind: 'unchanged', item: { ...first.item, state: 'retired' } },
    changes: 2,
  });
});

test('it answers unchanged for a restore of an active item', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });
  const restore = await ctx.write((tx) => ctx.beds.restore(tx, first.item.item, 1));

  expect(restore).toStrictEqual({ kind: 'unchanged', item: first.item });
});

test('it lists only the items that hold a flag', async () => {
  const ctx = await setupTest();
  const herbs = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.seed.bed({ name: 'roses', plants: ['rose'] });

  await ctx.write((tx) =>
    ctx.beds.flag(tx, herbs.item.item, { base: 1, name: 'watered', on: true }),
  );

  const flagged = await ctx.read((tx) => ctx.beds.list(tx, { flag: 'watered' }));

  expect(flagged.map((head) => [head.item.id, head.flags])).toStrictEqual([
    [herbs.item.item.id, ['watered']],
  ]);
});

test('it drops a flag that is turned off', async () => {
  const ctx = await setupTest();
  const herbs = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) =>
    ctx.beds.flag(tx, herbs.item.item, { base: 1, name: 'watered', on: true }),
  );

  await ctx.write((tx) =>
    ctx.beds.flag(tx, herbs.item.item, { base: 1, name: 'watered', on: false }),
  );

  const flagged = await ctx.read((tx) => ctx.beds.list(tx, { flag: 'watered' }));

  expect(flagged).toStrictEqual([]);
});

test('it reverses an edit with a new version that holds the body before the edit', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const editResult = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const edited = getApplied(editResult);

  const undone = await ctx.write((tx) => ctx.beds.undo(tx, edited.changeID));

  expect(undone).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: { ...first.item, version: 3, eventID: expect.any(String) },
  });
});

test('it carries back the clear fields of the version an undo restores', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'herbs', plants: ['basil'] }, { clear: { provenance: 'owner' } }),
  );

  const first = getApplied(writeResult);

  const editResult = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const edited = getApplied(editResult);

  const undoResult = await ctx.write((tx) => ctx.beds.undo(tx, edited.changeID));

  const undone = getApplied(undoResult);

  const event = await ctx.readEventClear(undone.changeID);

  expect(event).toStrictEqual({
    kind: 'garden.bed-edited',
    clear: {
      provenance: 'owner',
      versions: { change: 'edit', version: 3, undoes: edited.changeID },
    },
  });
});

test('it keeps the clear fields an undo is given over those of the version it restores', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'herbs', plants: ['basil'] }, { clear: { provenance: 'owner' } }),
  );

  const first = getApplied(writeResult);

  const editResult = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const edited = getApplied(editResult);

  const undoResult = await ctx.write((tx) =>
    ctx.beds.undo(tx, edited.changeID, { clear: { provenance: 'helper' } }),
  );

  const undone = getApplied(undoResult);

  const event = await ctx.readEventClear(undone.changeID);

  expect(event).toStrictEqual({
    kind: 'garden.bed-edited',
    clear: {
      provenance: 'helper',
      versions: { change: 'edit', version: 3, undoes: edited.changeID },
    },
  });
});

test('it retires the item when it undoes the write that made it', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });
  const undone = await ctx.write((tx) => ctx.beds.undo(tx, first.changeID));

  expect(undone).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: { ...first.item, state: 'retired' },
  });
});

test('it restores the item when it undoes a retire', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });
  const retireResult = await ctx.write((tx) => ctx.beds.retire(tx, first.item.item, 1));

  const retired = getApplied(retireResult);

  const undone = await ctx.write((tx) => ctx.beds.undo(tx, retired.changeID));

  expect(undone).toStrictEqual({ kind: 'applied', changeID: expect.any(String), item: first.item });
});

test('it turns a flag back off when it undoes the flag', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const flagResult = await ctx.write((tx) =>
    ctx.beds.flag(tx, first.item.item, { base: 1, name: 'watered', on: true }),
  );

  const flagged = getApplied(flagResult);

  const undone = await ctx.write((tx) => ctx.beds.undo(tx, flagged.changeID));

  expect(undone).toStrictEqual({ kind: 'applied', changeID: expect.any(String), item: first.item });
});

test('it answers a repeated undo as unchanged and records no change', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) => ctx.beds.undo(tx, first.changeID));

  const repeat = await ctx.write((tx) => ctx.beds.undo(tx, first.changeID));
  const changes = await ctx.read((tx) => ctx.beds.changes(tx, first.item.item));

  expect({ repeat, changes: changes.length }).toStrictEqual({
    repeat: { kind: 'unchanged', item: { ...first.item, state: 'retired' } },
    changes: 2,
  });
});

test('it answers stale for an undo of a change that a later change followed', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const stale = await ctx.write((tx) => ctx.beds.undo(tx, first.changeID));

  expect(stale).toStrictEqual({ kind: 'stale', current: 2 });
});

test('it refuses an undo whose reversal the feature check refuses', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  const editResult = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const edited = getApplied(editResult);
  const closed = buildClosedUndoBeds();

  const refused = await ctx.write((tx) => closed.undo(tx, edited.changeID));

  expect(refused).toStrictEqual({
    kind: 'refused',
    code: 'no-undo-today',
    message: 'undo is closed today',
  });
});

test('it answers missing for an undo of a change it never made', async () => {
  const ctx = await setupTest();
  const missing = await ctx.write((tx) => ctx.beds.undo(tx, 'no-such-change'));

  expect(missing).toStrictEqual({ kind: 'missing' });
});

test('it reads a damaged body as damaged, naming its event, and never as forgotten', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.damage(first.item.eventID);

  const read = await ctx.read((tx) => ctx.beds.read(tx, first.item.item));

  expect(read).toStrictEqual({
    kind: 'damaged',
    eventID: first.item.eventID,
    detail: expect.any(String),
  });
});

test('it answers damaged for an edit of an item whose current body is damaged, and records no change', async () => {
  const ctx = await setupTest();
  const first = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });

  await ctx.damage(first.item.eventID);

  const edit = await ctx.write((tx) =>
    ctx.beds.edit(tx, first.item.item, { base: 1, body: { name: 'herbs', plants: ['mint'] } }),
  );

  const changes = await ctx.read((tx) => ctx.beds.changes(tx, first.item.item));

  expect({ edit, changes: changes.length }).toStrictEqual({
    edit: { kind: 'damaged', eventID: first.item.eventID, detail: expect.any(String) },
    changes: 1,
  });
});

test('it lists every item once across pages, in the order of the whole list, ties included', async () => {
  const ctx = await setupTest();

  for (const name of ['beans', 'carrots', 'leeks', 'onions', 'peas']) {
    await ctx.seed.bed({ name, plants: [] });
  }

  const whole = await ctx.read((tx) => ctx.beds.list(tx));

  const pages = await ctx.read(async (tx) => {
    const first = await ctx.beds.list(tx, { limit: 2 });
    const second = await ctx.beds.list(tx, { limit: 2, after: first[1] });
    const third = await ctx.beds.list(tx, { limit: 2, after: second[1] });

    return [...first, ...second, ...third];
  });

  expect(pages).toStrictEqual([...whole]);
});

test('it puts the feature clear fields on the event beside its own', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'herbs', plants: ['basil'] }, { clear: { provenance: 'owner' } }),
  );

  const written = getApplied(writeResult);

  const event = await ctx.readEventClear(written.changeID);

  expect(event).toStrictEqual({
    kind: 'garden.bed-written',
    clear: { provenance: 'owner', versions: { change: 'write', version: 1 } },
  });
});

test('it refuses a feature clear field under the key the helpers keep for their own', async () => {
  const ctx = await setupTest();

  const writing = ctx.write((tx) =>
    ctx.beds.write(tx, { name: 'herbs', plants: [] }, { clear: { versions: 'mine' } }),
  );

  await expect(writing).rejects.toThrowWithMessage(Error, /versions/u);
});

test('it leaves no item behind when the transaction that wrote it fails', async () => {
  const ctx = await setupTest();

  const outcome = await ctx
    .write(async (tx) => {
      await ctx.beds.write(tx, { name: 'herbs', plants: ['basil'] });

      throw new Error('the action failed after its write');
    })
    .then(() => 'committed')
    .catch(() => 'rolled back');

  const listed = await ctx.read((tx) => ctx.beds.list(tx, { state: 'any' }));

  expect({ outcome, listed }).toStrictEqual({ outcome: 'rolled back', listed: [] });
});

test('it gives an item type with undo turned off no undo helper', () => {
  const rules = versioned<VersionsTables<'garden', 'rule'>>()({
    owner: 'garden',
    type: 'rule',
    body: z.object({ text: z.string() }),
    undo: false,
  });

  expectTypeOf(rules).not.toHaveProperty('undo');

  expect(Object.hasOwn(rules, 'undo')).toBe(false);
});

test('it refuses at the type check an item type whose tables the feature lacks', () => {
  expectTypeOf<TablesCheck<VersionsTables<'garden', 'bed'>, 'garden', 'path'>>().toEqualTypeOf<{
    readonly missingTables: "add VersionsTables<'garden', 'path'> to the feature's tables";
  }>();

  expectTypeOf<TablesCheck<VersionsTables<'garden', 'bed'>, 'garden', 'bed'>>().toBeUnknown();
});
