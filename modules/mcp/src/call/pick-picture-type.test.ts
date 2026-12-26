import { expect, test } from 'bun:test';
import { pickPictureType } from './pick-picture-type.ts';

test.each([
  ['image/png', '89504e470d0a1a0a00'],
  ['image/jpeg', 'ffd8ffe000104a46'],
  ['image/gif', '474946383961'],
  ['image/webp', '524946460000000057454250'],
  [null, '524946460000000057415645'],
  [null, '3c7376673e'],
  [null, ''],
] as const)('it reads the type %p from the first bytes', (type, hex) => {
  expect(pickPictureType(Uint8Array.fromHex(hex))).toBe(type);
});
