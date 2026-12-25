import { expect, test } from 'bun:test';
import { toPlaceHash } from './to-place-hash.ts';

test('it names a time as a place', () => {
  expect(toPlaceHash(1200)).toBe('at-1200');
});
