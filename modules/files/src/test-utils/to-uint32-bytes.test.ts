import { expect, test } from 'bun:test';
import { toUint32Bytes } from './to-uint32-bytes.ts';

test.each([
  [true, [0x78, 0x56, 0x34, 0x12]],
  [false, [0x12, 0x34, 0x56, 0x78]],
])('it orders the bytes of a number for little endian %p', (isLittleEndian, bytes) => {
  expect(toUint32Bytes(0x12_34_56_78, isLittleEndian)).toStrictEqual(bytes);
});
