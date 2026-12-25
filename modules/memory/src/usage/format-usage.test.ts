import { expect, test } from 'bun:test';
import { formatUsage } from './format-usage.ts';

test('it says how often an item came up, in which ways, and when last', () => {
  const usage = {
    item_id: 'a',
    searches: 9,
    triggers: 3,
    related: 2,
    named: 4,
    first_at_ms: 0,
    last_at_ms: 0,
  };

  expect(formatUsage(usage, 3 * 86_400_000)).toBe(
    'came up 14 times (9 in searches, 5 by itself), last 3 days ago',
  );
});

test.each([
  ['no reads', null],
  [
    'reads by its ID alone',
    {
      item_id: 'a',
      searches: 0,
      triggers: 0,
      related: 0,
      named: 2,
      first_at_ms: 1,
      last_at_ms: null,
    },
  ],
])('it says that an item with %s never came up', (_, usage) => {
  expect(formatUsage(usage, 86_400_000)).toBe('never came up');
});
