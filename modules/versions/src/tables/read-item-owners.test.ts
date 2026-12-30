import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';

function setupTest() {
  return startGarden();
}

test('it names the actor of the first version after the item is edited', async () => {
  const ctx = await setupTest();
  const bed = await ctx.seed.bed({ name: 'herbs', plants: [] });

  await ctx.change({
    kind: 'edit',
    id: bed.item.item.id,
    base: 1,
    body: { name: 'greens', plants: [] },
  });

  const owners = await ctx.read((tx) => ctx.beds.readOwners(tx));

  expect([...owners]).toStrictEqual([
    [bed.item.item.id, { makerActorID: 'system/garden', isSystem: false }],
  ]);
});

test('it keeps the maker of a forgotten item', async () => {
  const ctx = await setupTest();
  const bed = await ctx.seed.bed({ name: 'herbs', plants: [] });

  await ctx.write((tx) => tx.forget({ type: 'garden.bed', id: bed.item.item.id }));

  const owners = await ctx.read((tx) => ctx.beds.readOwners(tx, [bed.item.item.id]));

  expect(owners.get(bed.item.item.id)).toStrictEqual({
    makerActorID: 'system/garden',
    isSystem: false,
  });
});
