import { expect, test } from 'bun:test';
import { buildMockMemoryNotice } from '../test-utils/build-mock-memory-notice.ts';
import { pickNoticeStatus } from './pick-notice-status.ts';

test.each([
  [{ undo: 'available' as const }, 'open' as const],
  [{ undo: 'undone' as const }, 'undone' as const],
  [{ undo: 'changed-since' as const }, 'changed' as const],
  [{ undo: 'changed-since' as const, state: 'retired' as const }, 'retired' as const],
  [
    { undo: 'changed-since' as const, state: 'retired' as const, change: 'retired' as const },
    'changed' as const,
  ],
  [{ text: null }, 'gone' as const],
])('it reads a notice with %p as %p', (overrides, expected) => {
  expect(pickNoticeStatus(buildMockMemoryNotice(overrides))).toBe(expected);
});
