import { expect, test } from 'bun:test';
import { pickNextThreadID } from './pick-next-thread-id.ts';

test.each([
  { when: 'none is ready', ready: [], failed: ['oak'], next: null },
  { when: 'none failed', ready: ['oak', 'elm'], failed: [], next: 'oak' },
  { when: 'the first failed', ready: ['oak', 'elm'], failed: ['oak'], next: 'elm' },
  { when: 'each failed', ready: ['oak', 'elm'], failed: ['elm', 'oak'], next: 'elm' },
  { when: 'one that failed is not ready', ready: ['oak'], failed: ['ash', 'oak'], next: 'oak' },
])('it picks $next when $when', (row) => {
  expect(pickNextThreadID(row.ready, new Set(row.failed))).toBe(row.next);
});
