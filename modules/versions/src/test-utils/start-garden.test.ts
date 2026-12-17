import { expect, test } from 'bun:test';
import { startGarden } from './start-garden.ts';

test('it seeds a bed through the feature write, readable back', async () => {
  const garden = await startGarden();
  const seeded = await garden.seed.bed({ name: 'herbs', plants: ['basil'] });
  const read = await garden.read((tx) => garden.beds.read(tx, seeded.item.item));

  expect(read).toStrictEqual({ kind: 'found', item: seeded.item });
});
