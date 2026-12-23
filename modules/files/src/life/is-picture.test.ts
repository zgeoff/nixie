import { expect, test } from 'bun:test';
import { isPicture } from './is-picture.ts';

test.each([
  ['image/png', '89504e470d0a1a0a', true],
  ['image/webp', '52494646000000005745425056503820', true],
  ['image/png', '3c7363726970743e', false],
  ['image/svg+xml', '3c7376673e', false],
  ['text/csv', '89504e470d0a1a0a', false],
])('#isPicture says of %s starting %s: %p', (mediaType, start, isShown) => {
  expect(isPicture(mediaType, Uint8Array.fromHex(start))).toBe(isShown);
});
