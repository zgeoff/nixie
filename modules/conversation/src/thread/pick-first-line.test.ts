import { expect, test } from 'bun:test';
import { pickFirstLine } from './pick-first-line.ts';

test.each([
  {
    name: 'the first line that has words',
    text: '\n  Count the pears.\nThen the plums.',
    line: 'Count the pears.',
  },
  { name: '80 characters of a long line', text: 'a'.repeat(81), line: 'a'.repeat(80) },
  { name: 'an emoji of several code points whole', text: '👩‍🌾'.repeat(81), line: '👩‍🌾'.repeat(80) },
  { name: 'nothing of a text with no words', text: ' \n ', line: '' },
])('it gives $name', (example) => {
  expect(pickFirstLine(example.text)).toBe(example.line);
});
