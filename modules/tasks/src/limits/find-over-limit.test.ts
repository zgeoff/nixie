import { expect, test } from 'bun:test';
import { findOverLimit } from './find-over-limit.ts';

test.each([
  { title: 'nothing', asked: {}, over: null },
  { title: 'a limit at the most', asked: { dollars: 5 }, over: null },
  { title: 'no limit on a meter', asked: { turns: null }, over: null },
  { title: 'turns past the most', asked: { turns: 101 }, over: { limit: 'turns', max: 100 } },
  { title: 'dollars past the most', asked: { dollars: 5.01 }, over: { limit: 'dollars', max: 5 } },
] as const)('it checks $title against the most', (row) => {
  expect(findOverLimit(row.asked, { turns: 100, dollars: 5 })).toStrictEqual(row.over);
});

test('it takes any limit on a meter with no most', () => {
  expect(findOverLimit({ turns: 5000 }, { turns: null, dollars: null })).toBeNull();
});
