import { expect, test } from 'bun:test';
import { getApplied } from './get-applied.ts';
import { stageGarden } from './stage-garden.ts';

test('it keeps what a first host wrote readable from a second host on the same store', async () => {
  const garden = await stageGarden();

  await garden.start();

  const written = await garden.change({ kind: 'write', body: { name: 'herbs', plants: [] } });

  const applied = getApplied(written);

  await garden.restart();

  const read = await garden.read(applied.item.item.id);

  expect(read.read).toStrictEqual({ kind: 'found', item: applied.item });
});
