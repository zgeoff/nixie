import { expect, test } from 'bun:test';
import { collectThreadHolds } from './collect-thread-holds.ts';

test('it collects the holds on the thread and on each of its agents, and none of another thread', () => {
  const own = [
    { type: 'conversation.thread', id: 'orchard' },
    { type: 'threads.thread', id: 'inbox-2' },
  ].map((subject) => ({ subject, reason: 'kernel.paused', sinceMs: 1000 }));

  const others = [
    { type: 'conversation.thread', id: 'meadow' },
    { type: 'threads.thread', id: 'inbox-9' },
    { type: 'kernel.everything', id: 'everything' },
  ].map((subject) => ({ subject, reason: 'kernel.paused', sinceMs: 1000 }));

  expect(
    collectThreadHolds([...others, ...own], {
      threadID: 'orchard',
      inboxIDs: ['inbox-1', 'inbox-2'],
    }),
  ).toStrictEqual(own);
});
