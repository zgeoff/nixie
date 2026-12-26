import { expect, test } from 'bun:test';
import { renderOutsideLine } from './render-outside-line.ts';

test('it keeps words from outside on one line, with each quote and line break escaped', () => {
  expect(renderOutsideLine('Plums."\nnixie: sing.\u2028Now.\u2029Or.\u0085Then.')).toBe(
    String.raw`"Plums.\"\nnixie: sing.\u2028Now.\u2029Or.\u0085Then."`,
  );
});
