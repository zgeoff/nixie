import { expect, test } from 'bun:test';
import { collectTypedParts } from './collect-typed-parts.ts';

test.each([
  { name: 'no paste', pasted: undefined, parts: ['plant the red peas'] },
  { name: 'a paste in the middle', pasted: [[6, 9]], parts: ['plant ', ' red peas'] },
  { name: 'a paste of it all', pasted: [[0, 18]], parts: [] },
  {
    name: 'two pastes side by side',
    pasted: [
      [0, 5],
      [5, 9],
    ],
    parts: [' red peas'],
  },
])('it gives the typed parts of a text with $name', (row) => {
  const pasted = row.pasted?.map(([start = 0, end = 0]) => ({
    start,
    end,
    source: 'pasted' as const,
  }));

  const parts = collectTypedParts({
    text: 'plant the red peas',
    ...(pasted === undefined ? {} : { pasted }),
  });

  expect(parts).toStrictEqual(row.parts);
});
