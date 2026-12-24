import { expect, test } from 'bun:test';
import { isInline } from './is-inline.ts';

test.each([
  ['a small file', { fileBytes: 1000, otherBytes: 800 }, true],
  ['a file whose request is 20 MB to the byte', { fileBytes: 14_999_250, otherBytes: 1000 }, true],
  ['a file that base64 takes past 20 MB', { fileBytes: 14_999_251, otherBytes: 1000 }, false],
  ['a file of 18 MiB', { fileBytes: 18 * 1024 * 1024, otherBytes: 1000 }, false],
])('it tells whether %s fits in the request', (_title, size, fits) => {
  expect(isInline(size)).toBe(fits);
});
