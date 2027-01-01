import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeShownInboxRead } from './make-shown-inbox-read.ts';

async function setupTest() {
  const testHost = await startTestHost({
    services: [],
    features: [],
    actors: [{ id: 'user', label: 'you' }],
  });

  const participant = {
    membershipID: 'membership-greenhouse',
    threadID: 'thread-greenhouse',
    inboxID: 'inbox-greenhouse',
    agentID: 'agent-greenhouse',
    model: null,
  };

  const readShownInbox = makeShownInboxRead(
    (_wired, inboxID) => {
      const found = inboxID === participant.inboxID ? participant : null;

      return Promise.resolve(found);
    },
    (_wired, threadID) => {
      const found =
        threadID === 'calls/evening'
          ? { threadID: participant.threadID, agentInboxID: participant.inboxID }
          : null;

      return Promise.resolve(found);
    },
  );

  return {
    readShownInbox: (cause: readonly SubjectRef[]) =>
      testHost.host.readPorts((wired) => readShownInbox(wired, cause)),
  };
}

test.each([
  {
    from: 'an agent',
    cause: [{ type: 'threads.thread', id: 'inbox-greenhouse' }],
    shown: 'inbox-greenhouse',
  },
  {
    from: 'a script that an agent started',
    cause: [
      { type: 'threads.thread', id: 'script-tally' },
      { type: 'threads.thread', id: 'inbox-greenhouse' },
      { type: 'scripts.script', id: 'script-tally' },
    ],
    shown: 'inbox-greenhouse',
  },
  {
    from: 'a call',
    cause: [{ type: 'threads.thread', id: 'calls/evening' }],
    shown: 'inbox-greenhouse',
  },
  { from: 'the user', cause: [], shown: CONVERSATION_THREAD_ID },
])('it shows what $from sends in $shown', async (row) => {
  const ctx = await setupTest();
  const shown = await ctx.readShownInbox(row.cause);

  expect(shown).toBe(row.shown);
});
