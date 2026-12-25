import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import { startGarden } from '../test-utils/start-garden.ts';

function setupTest() {
  return startGarden();
}

test('it gives each item of a mixed batch what reading it alone gives, in the order given', async () => {
  const ctx = await setupTest();
  const herbs = await ctx.seed.bed({ name: 'herbs', plants: ['basil'] });
  const roses = await ctx.seed.bed({ name: 'roses', plants: ['moss rose'] });
  const gone = await ctx.seed.bed({ name: 'gone', plants: [] });
  const damaged = await ctx.seed.bed({ name: 'damaged', plants: [] });
  const misshapen = await ctx.seed.bed({ name: 'misshapen', plants: [] });

  await ctx.write(async (tx) => {
    await ctx.beds.edit(tx, herbs.item.item, {
      base: 1,
      body: { name: 'herbs', plants: ['basil', 'mint'] },
    });

    await ctx.beds.flag(tx, herbs.item.item, { base: 2, name: 'watered', on: true });
    await ctx.beds.flag(tx, herbs.item.item, { base: 2, name: 'shaded', on: true });
    await ctx.beds.retire(tx, roses.item.item, 1);
    await tx.forget({ type: 'garden.bed', id: gone.item.item.id });

    // An edit event whose body no bed schema accepts, as an older version of the feature could leave.
    await tx.append({
      kind: 'garden.bed-edited',
      subject: { type: 'garden.bed', id: misshapen.item.item.id },
      clear: { versions: { change: 'edit', version: 2 } },
      copies: [],
      payload: { body: { name: 7 } },
    });
  });

  await ctx.damage(damaged.item.eventID);

  const batch = [
    herbs.item.item,
    { type: 'garden.bed', id: 'never-planted' },
    gone.item.item,
    damaged.item.item,
    misshapen.item.item,
    herbs.item.item,
    roses.item.item,
  ] as const;

  const reads = await ctx.read((tx) => ctx.beds.readMany(tx, batch));

  const alone = await ctx.read(async (tx) => {
    const each = [];

    for (const item of batch) {
      const read = await ctx.beds.read(tx, item);

      each.push(read);
    }

    return each;
  });

  expect(reads).toStrictEqual(alone);

  expect(reads.map((read) => (read.kind === 'damaged' ? read.detail : read.kind))).toStrictEqual([
    'found',
    'missing',
    'forgotten',
    expect.stringContaining('could not be opened'),
    expect.stringContaining('the body does not match its schema'),
    'found',
    'found',
  ]);
});

test('it runs no statement for an empty list', async () => {
  const ctx = await setupTest();

  const read = await ctx.read(async (tx) => {
    const statements = ctx.recordStatements();

    const reads = await ctx.beds.readMany(tx, []);

    return { reads, statements: statements.length };
  });

  expect(read).toStrictEqual({ reads: [], statements: 0 });
});

test('it reads 6 items in as many statements as 2', async () => {
  const ctx = await setupTest();

  const items: SubjectRef[] = [];

  for (const name of ['herbs', 'roses', 'ferns', 'beans', 'peas', 'kale']) {
    const bed = await ctx.seed.bed({ name, plants: [] });

    items.push(bed.item.item);
  }

  const counts = await ctx.read(async (tx) => {
    const few = ctx.recordStatements();

    await ctx.beds.readMany(tx, items.slice(0, 2));

    const many = ctx.recordStatements();

    await ctx.beds.readMany(tx, items);

    return { few: few.length, many: many.length };
  });

  expect(counts.many).toBe(counts.few);
});
