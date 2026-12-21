import { expect, test } from 'bun:test';
import { pickTextPage } from './pick-text-page.ts';

test.each([
  ['a text that fits', ['abc', 0, 10], { kind: 'page', start: 0, end: 3, next: null }],
  ['a text past the bytes', ['abcdef', 0, 4], { kind: 'page', start: 0, end: 4, next: 4 }],
  ['the last page of a text', ['abcdef', 4, 4], { kind: 'page', start: 4, end: 6, next: null }],
  ['quotes at their escaped size', ['"a"b', 0, 2], { kind: 'page', start: 0, end: 1, next: 1 }],
  [
    'a letter outside ASCII at its UTF-8 size',
    ['éa', 0, 2],
    { kind: 'page', start: 0, end: 1, next: 1 },
  ],
  ['an emoji whole, never split', ['😀a', 0, 1], { kind: 'page', start: 0, end: 2, next: 2 }],
  ['an emoji whole after a letter', ['a😀b', 1, 4], { kind: 'page', start: 1, end: 3, next: 3 }],
  ['no page from a start inside an emoji', ['😀a', 1, 10], { kind: 'inside-character' }],
  ['no page from a start at the end of a text', ['abc', 3, 10], { kind: 'past-end' }],
  ['no page from a start past the end of a text', ['abc', 9, 10], { kind: 'past-end' }],
  [
    'a page of an empty text from its start',
    ['', 0, 10],
    { kind: 'page', start: 0, end: 0, next: null },
  ],
] as const)('it takes %s', (_name, [text, start, maxBytes], expected) => {
  const measureBytes = (end: number) =>
    Buffer.byteLength(JSON.stringify(text.slice(start, end))) - 2;

  expect(pickTextPage(text, start, measureBytes, maxBytes)).toStrictEqual(expected);
});

test('it counts what the measure adds beside the text, such as the spans of the page', () => {
  const page = pickTextPage('abcdef', 0, (end) => end * 10, 35);

  expect(page).toStrictEqual({
    kind: 'page',
    start: 0,
    end: 3,
    next: 3,
  });
});
