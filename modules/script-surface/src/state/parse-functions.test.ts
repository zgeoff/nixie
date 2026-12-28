import { expect, test } from 'bun:test';
import { parseFunctions } from './parse-functions.ts';

test('it keeps a stored function name that differs from its operation', () => {
  const stored = JSON.stringify([{ operation: 'garden.open-door', area: 'doors', name: 'open' }]);

  expect(parseFunctions(stored)).toStrictEqual([
    { operation: 'garden.open-door', area: 'doors', name: 'open' },
  ]);
});
