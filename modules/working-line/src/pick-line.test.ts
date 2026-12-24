import { expect, test } from 'bun:test';
import { pickLine } from './pick-line.ts';

test.each([
  { answer: ' Sorting the seed list by colour…\n', line: 'Sorting the seed list by colour…' },
  { answer: 'p'.repeat(100), line: 'p'.repeat(100) },
  { answer: 'p'.repeat(101), line: null },
  { answer: 'Sorting the seeds\nby colour', line: null },
  { answer: `Sorting the seeds${String.fromCodePoint(0x20_28)}by colour`, line: null },
  { answer: '  ', line: null },
])('it picks $line from $answer', (row) => {
  expect(pickLine(row.answer)).toBe(row.line);
});
