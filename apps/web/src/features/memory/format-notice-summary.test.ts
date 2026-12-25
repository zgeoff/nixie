import { expect, test } from 'bun:test';
import { formatNoticeSummary } from './format-notice-summary.ts';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { buildMockMovedNotice } from './test-utils/build-mock-moved-notice.ts';

test.each([
  [[buildMockMemoryNotice()], 'Remembered 1 fact'],
  [[buildMockMemoryNotice(), buildMockMemoryNotice()], 'Remembered 2 facts'],
  [
    [buildMockMemoryNotice({ change: 'edited' }), buildMockMemoryNotice({ change: 'retired' })],
    'Edited 1 fact, Retired 1 fact',
  ],
  [[buildMockMemoryNotice({ change: 'restored' })], 'Restored 1 fact'],
  [
    [buildMockMemoryNotice({ change: 'pinned' }), buildMockMemoryNotice({ change: 'unpinned' })],
    'Pinned 1 fact, Unpinned 1 fact',
  ],
  [[buildMockMovedNotice()], 'Moved 15 facts from Places to Town'],
  [
    [buildMockMovedNotice({ topics: { from: null, to: 'Town' }, items: 1 })],
    'Moved 1 fact to Town',
  ],
  [[buildMockMovedNotice({ topics: null })], 'Moved 15 facts'],
])('it sums notices in case %# as the line you read', (notices, expected) => {
  expect(formatNoticeSummary(notices)).toBe(expected);
});
