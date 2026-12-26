import { expect, test } from 'bun:test';
import { toASCIIBytes } from './to-ascii-bytes.ts';

test('it returns the code of each character', () => {
  expect(toASCIIBytes('RIFF')).toStrictEqual([0x52, 0x49, 0x46, 0x46]);
});
