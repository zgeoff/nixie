import { expect, test } from 'bun:test';
import { hasPartOfPath } from './has-part-of-path.ts';

test.each([
  ['a', 'c', true],
  ['c', 'a', false],
  ['a', 'a', true],
] as const)('it says whether the links lead from %s to %s, past a loop', (start, end, has) => {
  const edges = [
    { from_id: 'a', to_id: 'b' },
    { from_id: 'b', to_id: 'c' },
    { from_id: 'c', to_id: 'b' },
  ];

  expect(hasPartOfPath(edges, start, end)).toBe(has);
});
