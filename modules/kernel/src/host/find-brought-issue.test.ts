import { expect, test } from 'bun:test';
import { buildMarket, buildStall } from '../test-utils/build-market.ts';
import { findBroughtIssue } from './find-brought-issue.ts';

test.each([
  [
    'a table that knows the bringer and its callers',
    [{ name: 'market', usableBy: ['you'] }],
    ['you'],
    null,
  ],
  [
    'a table made without the bringer',
    [],
    ['you'],
    'market brings features, and the capabilities table was made without it',
  ],
  [
    'a caller the table knows nothing of',
    [{ name: 'market', usableBy: ['you'] }],
    ['helpers'],
    'market lets you use what it brings, and the capabilities table knows no you',
  ],
  [
    'a table made with a market that other callers may use',
    [{ name: 'market', usableBy: ['helpers'] }],
    ['you', 'helpers'],
    'market lets you use what it brings, and the capabilities table was made with a market that lets helpers use it',
  ],
])('it answers %s', (_name, bringers, callers, issue) => {
  const features = [buildStall({ name: 'stall', words: ['wave'] }), buildMarket()];

  expect(findBroughtIssue({ rows: [], callers, bringers }, features)).toBe(issue);
});

test('it refuses a table whose bringer names one caller with a comma where the feature names two', () => {
  const features = [{ ...buildMarket(), usableBy: ['left', 'right'] }];

  const table = {
    rows: [],
    callers: ['left', 'right', 'left,right'],
    bringers: [{ name: 'market', usableBy: ['left,right'] }],
  };

  expect(findBroughtIssue(table, features)).toBe(
    'market lets left, right use what it brings, and the capabilities table was made with a market that lets left,right use it',
  );
});
