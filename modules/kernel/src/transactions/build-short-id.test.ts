import { expect, test } from 'bun:test';
import { SHORT_ID_BYTES, buildShortID } from './build-short-id.ts';

test.each([
  ['bed', [0, 1, 2, 3], 'bed_0123'],
  ['qst', [10, 35, 36, 71], 'qst_az0z'],
  ['rem', [255, 0, 9, 9], 'rem_3099'],
])('it builds prefix %s with bytes %p as %s', (prefix, bytes, shortID) => {
  expect(buildShortID(prefix, Uint8Array.from(bytes))).toBe(shortID);
});

test('it builds a three-letter prefix, an underscore and 4 base-36 characters from any bytes', () => {
  const shortID = buildShortID('msg', crypto.getRandomValues(new Uint8Array(SHORT_ID_BYTES)));

  expect(shortID).toMatch(/^[a-z]{3}_[0-9a-z]{4}$/u);
});
