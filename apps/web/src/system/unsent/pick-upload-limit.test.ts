import { expect, test } from 'bun:test';
import { pickUploadLimit } from './pick-upload-limit.ts';

test.each([
  { name: 'a tiny file', bytes: 64, failures: 0, expected: 60_001 },
  { name: 'a big file', bytes: 6_400_000, failures: 0, expected: 160_000 },
  { name: 'a big file after one lost try', bytes: 6_400_000, failures: 1, expected: 260_000 },
  { name: 'a big file after many lost tries', bytes: 6_400_000, failures: 40, expected: 3_260_000 },
])('it gives $name $expected ms', (row) => {
  expect(pickUploadLimit(row.bytes, row.failures)).toBe(row.expected);
});
