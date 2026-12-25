import { expect, test } from 'bun:test';
import { cutText } from './cut-text.ts';

test.each([
  { name: 'keeps a text at the limit', text: 'a🌧', cut: 'a🌧' },
  { name: 'cuts a longer one after a whole emoji', text: 'a🌧b', cut: 'a🌧' },
])('it $name', (row) => {
  expect(cutText(row.text, 2)).toBe(row.cut);
});
