import { expect, test } from 'bun:test';
import { pickShownSpans } from './pick-shown-spans.ts';

test.each([
  ['a span inside the stretch, from its start', 10, 20, [{ start: 2, end: 6 }]],
  ['a span that starts before the stretch, cut at its start', 13, 20, [{ start: 0, end: 3 }]],
  ['a span that runs past the stretch, cut at its end', 0, 14, [{ start: 12, end: 14 }]],
  ['no span outside the stretch', 16, 20, []],
])('it keeps %s', (_name, start, end, expected) => {
  const spans = pickShownSpans([{ start: 12, end: 16, source: 'pasted' }], start, end);

  expect(spans.map((span) => ({ start: span.start, end: span.end }))).toStrictEqual(expected);
});
