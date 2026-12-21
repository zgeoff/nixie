import { expect, test } from 'bun:test';
import type { PastedSpan } from '../types.ts';
import { pickPastedSpans } from './pick-pasted-spans.ts';

test.each<[string, readonly PastedSpan[], readonly PastedSpan[]]>([
  [
    'spans in order inside the text',
    [
      { start: 0, end: 3, source: 'pasted' },
      { start: 5, end: 9, source: 'dropped' },
    ],
    [
      { start: 0, end: 3, source: 'pasted' },
      { start: 5, end: 9, source: 'dropped' },
    ],
  ],
  ['a span that runs past the end', [{ start: 2, end: 12, source: 'pasted' }], []],
  ['an empty span', [{ start: 4, end: 4, source: 'pasted' }], []],
  [
    'spans that overlap',
    [
      { start: 0, end: 5, source: 'pasted' },
      { start: 4, end: 8, source: 'pasted' },
    ],
    [],
  ],
  [
    'spans out of order',
    [
      { start: 5, end: 8, source: 'pasted' },
      { start: 0, end: 3, source: 'pasted' },
    ],
    [],
  ],
])(
  '#pickPastedSpans keeps every span only when it can place them all, given %s',
  (_case, spans, kept) => {
    expect(pickPastedSpans('plant peas', spans)).toStrictEqual(kept);
  },
);
