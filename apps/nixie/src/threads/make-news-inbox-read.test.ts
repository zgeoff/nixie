import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeNewsInboxRead } from './make-news-inbox-read.ts';

// The read over one call on the gate that came from the allotment, which answers for its own thread.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const call: { hasEnded: boolean } = { hasEnded: false };

  const readNewsInbox = makeNewsInboxRead((_wired, action) => {
    const isCall = action.cause.some((subject) => subject.id === 'call-on-the-gate');
    const asking = isCall ? { hasEnded: call.hasEnded, agentInboxID: 'allotment' } : null;

    return Promise.resolve(asking);
  });

  return {
    call,
    read: (threadID: string) => testHost.host.writePorts((wired) => readNewsInbox(wired, threadID)),
  };
}

test('it gives a thread that is no call its own', async () => {
  const ctx = await setupTest();
  const inboxID = await ctx.read('orchard');

  expect(inboxID).toBe('orchard');
});

test('it gives a call that still runs its own thread', async () => {
  const ctx = await setupTest();
  const inboxID = await ctx.read('call-on-the-gate');

  expect(inboxID).toBe('call-on-the-gate');
});

test('it gives a call that ended the inbox of the agent in the thread it came from', async () => {
  const ctx = await setupTest();

  ctx.call.hasEnded = true;

  const inboxID = await ctx.read('call-on-the-gate');

  expect(inboxID).toBe('allotment');
});
