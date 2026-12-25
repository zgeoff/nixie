import { expect, test } from 'bun:test';
import { collectOutListing, isFilesLimitPassed } from './collect-out-listing.ts';

test('it lists each file of the find output in path order', () => {
  const output = new TextEncoder().encode('5 b.txt\u00006 a/c.csv\u0000');

  expect(collectOutListing(output)).toStrictEqual({
    files: [
      { path: 'out/a/c.csv', bytes: 6 },
      { path: 'out/b.txt', bytes: 5 },
    ],
    leftOut: 0,
  });
});

test('it keeps a space inside a path', () => {
  const output = new TextEncoder().encode('3 my chart.png\u0000');

  expect(collectOutListing(output)).toStrictEqual({
    files: [{ path: 'out/my chart.png', bytes: 3 }],
    leftOut: 0,
  });
});

test('it lists nothing for an empty output', () => {
  expect(collectOutListing(new Uint8Array())).toStrictEqual({ files: [], leftOut: 0 });
});

test('it leaves out and counts a name in a broken encoding, and keeps the files around it', () => {
  const encoder = new TextEncoder();

  const output = Buffer.concat([
    encoder.encode('5 b.txt\0'),
    encoder.encode('7 beds-'),
    Uint8Array.from([0xff, 0xfe, 0]),
    encoder.encode('6 café.csv\0'),
  ]);

  expect(collectOutListing(output)).toStrictEqual({
    files: [
      { path: 'out/b.txt', bytes: 5 },
      { path: 'out/café.csv', bytes: 6 },
    ],
    leftOut: 1,
  });
});

test.each([
  { name: 'a cut listing', files: 0, bytes: 0, isCut: true, expected: true },
  { name: '51 files', files: 51, bytes: 1, isCut: false, expected: true },
  { name: '50 files', files: 50, bytes: 1, isCut: false, expected: false },
  { name: 'more than 20 MiB', files: 1, bytes: 20 * 1024 * 1024 + 1, isCut: false, expected: true },
  { name: 'exactly 20 MiB', files: 1, bytes: 20 * 1024 * 1024, isCut: false, expected: false },
])('it says $expected for $name', (row) => {
  const listed = Array.from({ length: row.files }, () => ({
    path: 'out/a',
    bytes: row.files === 1 ? row.bytes : 1,
  }));

  expect(isFilesLimitPassed(listed, row.isCut)).toBe(row.expected);
});
