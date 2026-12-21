import { expect, test } from 'bun:test';
import { pickTextPage } from './pick-text-page.ts';

test.each([
  ['a text that fits', ['abc', 0, 10], { start: 0, end: 3, next: null }],
  ['a text past the bytes', ['abcdef', 0, 4], { start: 0, end: 4, next: 4 }],
  ['the last page of a text', ['abcdef', 4, 4], { start: 4, end: 6, next: null }],
  ['quotes at their escaped size', ['"a"b', 0, 2], { start: 0, end: 1, next: 1 }],
  ['a letter outside ASCII at its UTF-8 size', ['éa', 0, 2], { start: 0, end: 1, next: 1 }],
  ['an emoji whole, never split', ['😀a', 0, 1], { start: 0, end: 2, next: 2 }],
  ['an emoji whole from a start inside it', ['😀a', 1, 10], { start: 0, end: 3, next: null }],
] as const)('it takes %s', (_name, [text, start, maxBytes], expected) => {
  expect(pickTextPage(text, start, maxBytes)).toStrictEqual(expected);
});
