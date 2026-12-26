import { expect, test } from 'bun:test';
import { pickMediaType } from './pick-media-type.ts';

test.each([
  ['PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0], 'image/png'],
  ['JPEG', [0xff, 0xd8, 0xff, 0xe0], 'image/jpeg'],
  ['GIF', [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'image/gif'],
  ['WebP', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'image/webp'],
])('it reads a %s from its bytes, whatever its ending', (_format, bytes, expected) => {
  expect(pickMediaType('scan.dat', new Uint8Array(bytes))).toBe(expected);
});

test.each([
  ['report.pdf', 'application/pdf'],
  ['Report.PDF', 'application/pdf'],
  ['tides.tsv', 'text/tab-separated-values'],
  ['notes', 'application/octet-stream'],
  ['csv', 'application/octet-stream'],
  ['.json', 'application/octet-stream'],
  ['x.constructor', 'application/octet-stream'],
])('it picks the type of %s from its ending', (name, expected) => {
  expect(pickMediaType(name, new TextEncoder().encode('plain'))).toBe(expected);
});
