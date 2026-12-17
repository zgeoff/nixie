import { expect, test } from 'bun:test';
import { buildReplacedValue } from './build-replaced-value.ts';

test('it writes each replacement at its path and copies the rest', () => {
  const value = { plantID: 'p1', beds: [{ id: 'b1' }, { id: 'b2' }], name: 'Basil' };

  const replaced = buildReplacedValue(value, [
    { path: ['plantID'], value: 'plant-uuid' },
    { path: ['beds', 1, 'id'], value: 'bed-uuid' },
  ]);

  expect(replaced).toStrictEqual({
    plantID: 'plant-uuid',
    beds: [{ id: 'b1' }, { id: 'bed-uuid' }],
    name: 'Basil',
  });
});
