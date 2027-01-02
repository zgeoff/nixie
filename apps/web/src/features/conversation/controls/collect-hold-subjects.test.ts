import { expect, test } from 'bun:test';
import { collectHoldSubjects } from './collect-hold-subjects.ts';

test('it holds the thread and the inbox of each agent in it', () => {
  expect(collectHoldSubjects('orchard', ['inbox-1', 'inbox-2'])).toStrictEqual([
    { type: 'conversation.thread', id: 'orchard' },
    { type: 'threads.thread', id: 'inbox-1' },
    { type: 'threads.thread', id: 'inbox-2' },
  ]);
});
