import { expect, test } from 'bun:test';
import { findWhenRefusal } from './find-when-refusal.ts';

test('it refuses a wait while no installed feature offers a trigger', () => {
  const refused = findWhenRefusal({ on: 'bell.rang', match: {} }, [], new Map());

  expect(refused).toStrictEqual({
    kind: 'refused',
    path: 'on',
    reason: 'nixie has nothing to wait for now.',
  });
});
