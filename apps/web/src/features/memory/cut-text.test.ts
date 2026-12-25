import { expect, test } from 'bun:test';
import { cutText } from './cut-text.ts';

test.each([
  { name: 'keeps a text at the limit', before: 'a', typed: 'a🌧b', kept: 'a🌧b' },
  { name: 'cuts what you type at the end', before: 'a🌧b', typed: 'a🌧bc', kept: 'a🌧b' },
  { name: 'keeps the end when you type at the front', before: 'abc', typed: '🌧abc', kept: 'abc' },
  { name: 'cuts what you paste in the middle', before: 'ab', typed: 'a🌧🌧b', kept: 'a🌧b' },
  { name: 'cuts what you paste over the whole text', before: 'ab', typed: '🌧🌧🌧🌧', kept: '🌧🌧🌧' },
])('it $name', (row) => {
  expect(cutText(row.typed, { before: row.before, limit: 3 })).toBe(row.kept);
});
