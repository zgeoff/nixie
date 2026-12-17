import { expect, test } from 'bun:test';
import { startGarden } from './start-garden.ts';

test('it refuses a bed of 4 plants through the garden check', async () => {
  const garden = await startGarden();

  const refused = await garden.change({
    kind: 'write',
    body: { name: 'crowded', plants: ['bean', 'pea', 'leek', 'kale'] },
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    code: 'too-many-plants',
    message: 'a bed holds at most 3 plants',
  });
});
