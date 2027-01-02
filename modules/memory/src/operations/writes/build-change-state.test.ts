import { expect, test } from 'bun:test';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it takes a retired item out of search and lists, and keeps it for a recall that names it', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  const retired = await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });
  const searched = await ctx.assistant.act('memory.recall', { query: 'ferns' });
  const listed = await ctx.owner.act('memory.recall', {});
  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readDone(retired)).toStrictEqual({ ...written, version: 1 });

  expect({
    searched: readRecalled(searched).items,
    listed: readRecalled(listed).items,
    named: readRecalled(named).items.map((item) => item.state),
  }).toStrictEqual({ searched: [], listed: [], named: ['retired'] });
});

test('it brings a restored item back into search', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });
  await ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 });

  const searched = await ctx.assistant.act('memory.recall', { query: 'ferns' });

  expect(readRecalled(searched).items.map((item) => item.text)).toStrictEqual([
    'Waters the ferns every Tuesday',
  ]);
});

test('it leaves a retired item out of a search that asks for retired items', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });

  const searched = await ctx.owner.act('memory.recall', { query: 'ferns', includeRetired: true });

  expect(readRecalled(searched).items).toStrictEqual([]);
});

test('it lists a retired item when a list asks for retired items', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });

  const listed = await ctx.owner.act('memory.recall', { includeRetired: true });

  expect(readRecalled(listed).items.map((item) => [item.itemID, item.state])).toStrictEqual([
    [written.itemID, 'retired'],
  ]);
});

test('it refuses to retire an item that is already retired', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });

  const again = await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'not-active' } });
});

test('it refuses to restore an item that is not retired', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  const restored = await ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 });

  expect(restored).toMatchObject({ kind: 'refused', refusal: { kind: 'not-retired' } });
});

test('it names no source for a retire or a restore, whose result holds no item text', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns every Tuesday',
      subject: 'owner',
    }),
  );

  const retired = await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });
  const restored = await ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 });

  expect([retired, restored]).toMatchObject([
    { kind: 'done', sources: [] },
    { kind: 'done', sources: [] },
  ]);
});
