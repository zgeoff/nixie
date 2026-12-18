import { expect, test } from 'bun:test';
import { pickNoticeThread } from './pick-notice-thread.ts';

test.each([
  { cause: [{ type: 'threads.thread', id: 'conversation' }], thread: 'conversation' },
  { cause: [{ type: 'threads.thread', id: 'jobs/j-1' }], thread: null },
  { cause: [], thread: null },
])('it names $thread for a notice whose cause is $cause', (testCase) => {
  expect(pickNoticeThread(testCase.cause)).toBe(testCase.thread);
});
