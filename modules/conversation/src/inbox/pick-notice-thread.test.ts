import { expect, test } from 'bun:test';
import { pickNoticeThread } from './pick-notice-thread.ts';

test.each([
  { cause: [{ type: 'agent.thread', id: 'conversation' }], thread: 'conversation' },
  { cause: [{ type: 'agent.thread', id: 'jobs/j-1' }], thread: null },
  { cause: [], thread: null },
])('it names $thread for a notice whose cause is $cause', (testCase) => {
  expect(pickNoticeThread(testCase.cause)).toBe(testCase.thread);
});
