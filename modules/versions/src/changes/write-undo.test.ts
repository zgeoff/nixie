import { expect, test } from 'bun:test';
import { getApplied } from '../test-utils/get-applied.ts';
import { stageGarden } from '../test-utils/stage-garden.ts';

async function setupTest() {
  const garden = await stageGarden();

  await garden.start();

  return garden;
}

test('it refuses to undo an edit whose earlier version was forgotten, and keeps the item', async () => {
  const ctx = await setupTest();

  const writeResult = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
  });

  const first = getApplied(writeResult);

  const editResult = await ctx.change({
    kind: 'edit',
    id: first.item.item.id,
    base: 1,
    body: { name: 'herbs', plants: ['mint'] },
  });

  const edited = getApplied(editResult);

  await ctx.erase({ eventID: first.item.eventID });

  const refused = await ctx.change({ kind: 'undo', changeID: edited.changeID });
  const current = await ctx.read(first.item.item.id);

  expect({ refused, current: current.read }).toStrictEqual({
    refused: { kind: 'refused', code: 'version-forgotten', message: expect.any(String) },
    current: { kind: 'found', item: { ...edited.item, actorID: ctx.ownerID } },
  });
});
