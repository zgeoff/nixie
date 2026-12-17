import { expect, test } from 'bun:test';
import { formatFileSize } from './format-file-size.ts';

test.each([
  [11, '11 B'],
  [1024, '1.0 KiB'],
  [1536, '1.5 KiB'],
  [20_447_232, '19.5 MiB'],
])('it shows %p bytes as %p', (bytes, expected) => {
  expect(formatFileSize(bytes)).toBe(expected);
});
