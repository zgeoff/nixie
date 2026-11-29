import { expect, test } from 'bun:test';
import { collectTypedWordSegments } from './collect-typed-word-segments';

test.each([
  [
    'a typed word that a pasted suffix continues',
    'visit example.org.au now',
    [
      { start: 0, end: 6, source: 'typed' as const },
      { start: 6, end: 17, source: 'typed' as const },
      { start: 17, end: 20, source: 'pasted' as const },
      { start: 20, end: 24, source: 'typed' as const },
    ],
    ['visit ', ' now'],
  ],
  [
    'a typed word that a pasted prefix precedes',
    'visit api.example.org now',
    [
      { start: 0, end: 6, source: 'typed' as const },
      { start: 6, end: 10, source: 'pasted' as const },
      { start: 10, end: 25, source: 'typed' as const },
    ],
    ['visit ', ' now'],
  ],
  [
    'a typed word that a space parts from pasted text',
    'visit example.org now',
    [
      { start: 0, end: 17, source: 'typed' as const },
      { start: 17, end: 21, source: 'pasted' as const },
    ],
    ['visit example.org'],
  ],
])('it drops from the segments %s', (_name, text, spans, expected) => {
  expect(collectTypedWordSegments({ text, spans })).toStrictEqual(expected);
});
