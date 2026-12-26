import { expect, test } from 'bun:test';
import { addMark } from './add-mark.ts';
import { hasMark } from './has-mark.ts';

test.each([
  { title: 'none yet', marks: undefined, kept: 'dddd' },
  { title: 'room for one more', marks: 'aaaa,bbbb', kept: 'aaaa,bbbb,dddd' },
  { title: 'no room for one more', marks: 'aaaa,bbbb,cccc', kept: 'bbbb,cccc,dddd' },
])('it adds a mark to $title within 14 characters', (row) => {
  expect(addMark(row.marks, 'dddd', 14)).toBe(row.kept);
});

test('it finds a whole mark and no part of one', () => {
  expect([
    hasMark('aaaa,bbbb', 'bbbb'),
    hasMark('aaaa,bbbb', 'bbb'),
    hasMark(undefined, 'a'),
  ]).toStrictEqual([true, false, false]);
});
