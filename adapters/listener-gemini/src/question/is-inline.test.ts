import { expect, test } from 'bun:test';
import { isInline } from './is-inline.ts';

test.each([
  ['a small file', { fileBytes: 1000, otherBytes: 800 }, true],
  ['a file whose request is 20 MiB to the byte', { fileBytes: 15_727_890, otherBytes: 1000 }, true],
  ['a file that base64 takes past 20 MiB', { fileBytes: 15_727_891, otherBytes: 1000 }, false],
  ['a file of 18 MiB', { fileBytes: 18 * 1024 * 1024, otherBytes: 1000 }, false],
])('it tells whether %s fits in the request', (_title, size, fits) => {
  expect(isInline(size)).toBe(fits);
});
