import { expect, test } from 'bun:test';
import { formatNoticeSummary } from './format-notice-summary.ts';

test.each([
  [[{ change: 'remembered' as const }], 'Remembered 1 thing'],
  [[{ change: 'remembered' as const }, { change: 'remembered' as const }], 'Remembered 2 things'],
  [
    [{ change: 'edited' as const }, { change: 'retired' as const }],
    'Edited 1 thing, Retired 1 thing',
  ],
  [[{ change: 'restored' as const }], 'Restored 1 thing'],
  [[{ change: 'pinned' as const }, { change: 'unpinned' as const }], 'Updated 2 things'],
])('it sums %p as %p', (notices, expected) => {
  expect(formatNoticeSummary(notices)).toBe(expected);
});
