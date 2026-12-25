import { expect, test } from 'bun:test';
import { parseFunctions } from './parse-functions.ts';

test('it reads each function with its place, also one that was stored by its operation alone', () => {
  const stored = JSON.stringify([
    'seed-trays.move-out',
    { operation: 'garden.open-door', area: 'doors', name: 'open' },
  ]);

  expect(parseFunctions(stored)).toStrictEqual([
    { operation: 'seed-trays.move-out', area: 'seedTrays', name: 'moveOut' },
    { operation: 'garden.open-door', area: 'doors', name: 'open' },
  ]);
});
