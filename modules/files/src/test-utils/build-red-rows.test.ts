import { expect, test } from 'bun:test';
import { buildRedRows } from './build-red-rows.ts';

test('#buildRedRows numbers the pixels in reading order', () => {
  expect(buildRedRows(1, 2)).toStrictEqual(Uint8Array.of(0, 0, 0, 0, 255, 0, 1, 0, 0, 255));
});
