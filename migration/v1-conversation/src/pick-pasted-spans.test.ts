import { expect, test } from 'bun:test';
import { pickPastedSpans } from './pick-pasted-spans.ts';

test('it keeps the pasted and dropped spans and leaves out the typed ones', () => {
  const pasted = pickPastedSpans('sow peas in May', [
    { start: 0, end: 4, source: 'typed' },
    { start: 4, end: 9, source: 'pasted' },
    { start: 9, end: 15, source: 'dropped' },
  ]);

  expect(pasted).toStrictEqual([
    { start: 4, end: 9, source: 'pasted' },
    { start: 9, end: 15, source: 'dropped' },
  ]);
});

test.each([
  { title: 'v1 kept none', spans: undefined },
  {
    title: 'one ends past the text',
    spans: [
      { start: 0, end: 3, source: 'pasted' },
      { start: 3, end: 99, source: 'dropped' },
    ],
  },
  {
    title: 'one has no known source',
    spans: [
      { start: 0, end: 3, source: 'pasted' },
      { start: 3, end: 8, source: 'dictated' },
    ],
  },
])('it keeps no span when $title', (row) => {
  expect(pickPastedSpans('sow peas', row.spans)).toStrictEqual([]);
});
