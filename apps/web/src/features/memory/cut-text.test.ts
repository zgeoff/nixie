import { expect, test } from 'bun:test';
import { cutText } from './cut-text.ts';

test.each([
  { name: 'keeps an emoji across the cursor whole', value: 'ab🌧c', selectionStart: 3, kept: 'abc' },
  { name: 'keeps a text at the limit', value: 'a🌧b', selectionStart: 4, kept: 'a🌧b' },
  { name: 'cuts what you type at the end', value: 'a🌧bc', selectionStart: 5, kept: 'a🌧b' },
  {
    name: 'keeps the end when you type at the front',
    value: '🌧abc',
    selectionStart: 2,
    kept: 'abc',
  },
  { name: 'cuts what you paste in the middle', value: 'aXbb', selectionStart: 3, kept: 'aXb' },
  {
    name: 'cuts what you paste over the whole text',
    value: 'XYZc',
    selectionStart: 4,
    kept: 'XYZ',
  },
  {
    name: 'cuts the end when the field has no cursor',
    value: 'abcd',
    selectionStart: null,
    kept: 'abc',
  },
])('it $name', (row) => {
  expect(cutText(row, 3)).toBe(row.kept);
});
