import { expect, test } from 'bun:test';
import { linkPayerThread } from './link-payer-thread.ts';

test.each([
  ['conversation', { label: 'The conversation that made it', to: '/' }],
  ['tasks/task-1', { label: 'The task that made it', to: '/tasks/task-1' }],
  ['tasks/task-1/run-4', { label: 'The task that made it', to: '/tasks/task-1' }],
  ['garden', null],
])('it links the thread %s to the page that shows it', (threadID, link) => {
  expect(linkPayerThread(threadID)).toStrictEqual(link);
});
