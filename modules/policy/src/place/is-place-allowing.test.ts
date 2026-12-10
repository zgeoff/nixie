import { expect, test } from 'bun:test';
import { isPlaceAllowing } from './is-place-allowing';

test.each(['read', 'known', 'act', 'self'] as const)(
  'it refuses a package install at the %s level',
  (trust) => {
    expect(isPlaceAllowing(trust, ['install_package'])).toBe(false);
  },
);

test('it allows a send at the act level', () => {
  expect(isPlaceAllowing('act', ['send'])).toBe(true);
});
