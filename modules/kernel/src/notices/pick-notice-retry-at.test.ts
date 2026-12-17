import { expect, test } from 'bun:test';
import { pickNoticeRetryAt } from './pick-notice-retry-at.ts';

test.each([
  { attempts: 1, expected: 1_030_000 },
  { attempts: 2, expected: 1_120_000 },
  { attempts: 3, expected: 1_480_000 },
  { attempts: 4, expected: 2_800_000 },
  { attempts: 9, expected: 2_800_000 },
])('#pickNoticeRetryAt waits longer after wait number $attempts', (row) => {
  expect(pickNoticeRetryAt(1_000_000, row.attempts)).toBe(row.expected);
});
