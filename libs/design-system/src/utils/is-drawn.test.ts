import { expect, test } from 'bun:test';
import { isDrawn } from './is-drawn.ts';

test.each([
  { name: 'undefined', part: undefined, isDrawnPart: false },
  { name: 'null', part: null, isDrawnPart: false },
  { name: 'false', part: false, isDrawnPart: false },
  { name: 'an empty text', part: '', isDrawnPart: false },
  { name: 'a count of 0', part: 0, isDrawnPart: true },
  { name: 'words', part: 'Beds', isDrawnPart: true },
])('it answers $isDrawnPart for $name', (row) => {
  expect(isDrawn(row.part)).toBe(row.isDrawnPart);
});
