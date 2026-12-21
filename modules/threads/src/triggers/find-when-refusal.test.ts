import { expect, test } from 'bun:test';
import { findWhenRefusal } from './find-when-refusal.ts';

test('it refuses a wait while no installed feature offers a trigger, and says what would let it wait', () => {
  const refused = findWhenRefusal({ on: 'bell.rang', match: {} }, [], new Map());

  expect(refused).toStrictEqual({
    kind: 'refused',
    path: 'on',
    reason:
      'No trigger is open to wait for, because no installed feature offers one. A feature that offers triggers must be installed first.',
  });
});
