import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeRecordAccess } from './make-record-access.ts';

async function setupTest() {
  const host = await startTestHost({ features: [] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const inboxes: Readonly<Record<string, { agentID: string; isBlind: boolean }>> = {
    'inbox-chat': { agentID: 'usual', isBlind: false },
    'inbox-blind': { agentID: 'usual', isBlind: true },
    'inbox-private': { agentID: 'usual', isBlind: false },
    'inbox-check': { agentID: 'usual', isBlind: false },
  };

  const startedBy: Readonly<Record<string, string>> = {
    'task-1': 'inbox-chat',
    'call-1': 'inbox-chat',
  };

  const canReadRecord = makeRecordAccess({
    readThread: (_wired, threadID) => {
      const starter = startedBy[threadID];

      const thread =
        starter === undefined
          ? null
          : { kind: 'tasks.run', state: 'open' as const, startedBy: starter };

      return Promise.resolve(thread);
    },
    isInboxID: (threadID) => threadID.startsWith('inbox-'),
    readInbox: (_wired, inboxID) => Promise.resolve(inboxes[inboxID] ?? null),
    canReadRecord: (_wired, _caller, inboxID) => Promise.resolve(inboxID !== 'inbox-private'),
  });

  return {
    // Whether work whose cause names these threads may read that thread's record.
    probeRead: (askers: readonly string[], threadID: string) =>
      host.host.readPorts((wired) =>
        canReadRecord(
          wired,
          { actorID: 'assistant', cause: askers.map((id) => ({ type: 'threads.thread', id })) },
          threadID,
        ),
      ),
  };
}

test.each([
  {
    scenario: 'an inbox that its owner opens',
    askers: ['inbox-chat'],
    threadID: 'inbox-chat',
    expected: true,
  },
  {
    scenario: 'no inbox that its owner keeps',
    askers: ['inbox-chat'],
    threadID: 'inbox-private',
    expected: false,
  },
  {
    scenario: 'a task for the inbox that started it',
    askers: ['inbox-chat'],
    threadID: 'task-1',
    expected: true,
  },
  {
    scenario: 'no task for another inbox',
    askers: ['inbox-check'],
    threadID: 'task-1',
    expected: false,
  },
  {
    scenario: 'no thread that is unknown',
    askers: ['inbox-chat'],
    threadID: 'task-gone',
    expected: false,
  },
  {
    scenario: 'its own record for a task',
    askers: ['task-1'],
    threadID: 'task-1',
    expected: true,
  },
  {
    scenario: 'no inbox for a task',
    askers: ['task-1'],
    threadID: 'inbox-chat',
    expected: false,
  },
  {
    scenario: 'no inbox for a script that a task started',
    askers: ['script-1', 'task-1'],
    threadID: 'inbox-chat',
    expected: false,
  },
  {
    scenario: 'its own record for a blind inbox',
    askers: ['inbox-blind'],
    threadID: 'inbox-blind',
    expected: true,
  },
  {
    scenario: "no task's thread for a blind inbox",
    askers: ['inbox-blind'],
    threadID: 'task-1',
    expected: false,
  },
  {
    scenario: 'no other inbox for a script that a blind inbox started',
    askers: ['script-1', 'inbox-blind'],
    threadID: 'inbox-chat',
    expected: false,
  },
  {
    scenario: 'nothing for an inbox that is unknown',
    askers: ['inbox-gone'],
    threadID: 'task-1',
    expected: false,
  },
])('it reads $scenario', async (row) => {
  const ctx = await setupTest();
  const isRead = await ctx.probeRead(row.askers, row.threadID);

  expect(isRead).toBe(row.expected);
});
