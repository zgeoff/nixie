import { expect, test } from 'bun:test';
import { isPictureType } from './is-picture-type.ts';

test.each([
  ['image/png', '89504e470d0a1a0a', true],
  ['image/jpeg', 'ffd8ffe000104a46', true],
  ['image/gif', '474946383961', true],
  ['image/webp', '52494646000000005745425056503820', true],
  ['image/png', '3c7363726970743e', false],
  ['image/jpeg', '89504e470d0a1a0a', false],
  ['image/png', '89504e4701020304', false],
  ['image/gif', '474946387a61', false],
  ['audio/mpeg', '3c7363726970743e', true],
])('#isPictureType takes %s starting %s: %p', (mediaType, start, isPicture) => {
  expect(isPictureType(mediaType, Uint8Array.fromHex(start))).toBe(isPicture);
});
