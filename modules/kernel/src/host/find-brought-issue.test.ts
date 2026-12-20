import { expect, test } from 'bun:test';
import { buildMarket, buildStall } from '../test-utils/build-market.ts';
import { findBroughtIssue } from './find-brought-issue.ts';

test.each([
  ['a table that knows the bringer and its callers', ['market'], ['you'], null],
  [
    'a table made without the bringer',
    [],
    ['you'],
    'market brings features, and the capabilities table was made without it',
  ],
  [
    'a caller the table knows nothing of',
    ['market'],
    ['tasks'],
    'market lets you use what it brings, and the capabilities table knows no you',
  ],
])('it answers %s', (_name, bringers, callers, issue) => {
  const features = [buildStall({ name: 'stall', words: ['wave'] }), buildMarket()];

  expect(findBroughtIssue({ rows: [], callers, bringers }, features)).toBe(issue);
});
