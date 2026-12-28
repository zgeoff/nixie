import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeMomentAccess } from './make-moment-access.ts';

async function setupTest() {
  const host = await startTestHost({ features: [] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const inboxes: Readonly<Record<string, { agentID: string; isBlind: boolean }>> = {
    conversation: { agentID: 'usual', isBlind: false },
    'inbox-check': { agentID: 'usual', isBlind: false },
    'inbox-other': { agentID: 'usual', isBlind: false },
    'inbox-blind': { agentID: 'usual', isBlind: true },
  };

  const canReadMoments = makeMomentAccess({
    isInboxID: (threadID) => threadID === 'conversation' || threadID.startsWith('inbox-'),
    readInbox: (_wired, inboxID) => Promise.resolve(inboxes[inboxID] ?? null),
    canReadRecord: (_wired, caller) => Promise.resolve(caller.actorID === 'user'),
  });

  return {
    // Whether an actor whose cause names these threads may reach that thread's moments.
    probeRead: (actorID: string, askers: readonly string[], threadID: string) =>
      host.host.readPorts((wired) =>
        canReadMoments(
          wired,
          { actorID, cause: askers.map((id) => ({ type: 'threads.thread', id })) },
          threadID,
        ),
      ),
  };
}

test.each([
  {
    scenario: 'every moment to the user',
    actorID: 'user',
    askers: [],
    threadID: 'inbox-check',
    expected: true,
  },
  {
    scenario: "no check's moment to other work outside a thread",
    actorID: 'service',
    askers: [],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "no check's moment to the user's ID on work in another thread",
    actorID: 'user',
    askers: ['conversation'],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "a check's moment to the check",
    actorID: 'assistant',
    askers: ['inbox-check'],
    threadID: 'inbox-check',
    expected: true,
  },
  {
    scenario: "a check's moment to its script",
    actorID: 'assistant',
    askers: ['script-1', 'inbox-check'],
    threadID: 'inbox-check',
    expected: true,
  },
  {
    scenario: "no check's moment to the main chat",
    actorID: 'assistant',
    askers: ['conversation'],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "no check's moment to another check",
    actorID: 'assistant',
    askers: ['inbox-other'],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "no check's moment to a task",
    actorID: 'assistant',
    askers: ['task-1'],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "no check's moment to a call",
    actorID: 'assistant',
    askers: ['call-1'],
    threadID: 'inbox-check',
    expected: false,
  },
  {
    scenario: "the main chat's moment to a task",
    actorID: 'assistant',
    askers: ['task-1'],
    threadID: 'conversation',
    expected: true,
  },
  {
    scenario: "the main chat's moment to a check",
    actorID: 'assistant',
    askers: ['inbox-check'],
    threadID: 'conversation',
    expected: true,
  },
  {
    scenario: "a task's moment to the main chat",
    actorID: 'assistant',
    askers: ['conversation'],
    threadID: 'task-1',
    expected: true,
  },
  {
    scenario: "a task's moment to another task",
    actorID: 'assistant',
    askers: ['task-2'],
    threadID: 'task-1',
    expected: true,
  },
  {
    scenario: "a blind check's own moment to it",
    actorID: 'assistant',
    askers: ['inbox-blind'],
    threadID: 'inbox-blind',
    expected: true,
  },
  {
    scenario: "no main chat's moment to a blind check",
    actorID: 'assistant',
    askers: ['inbox-blind'],
    threadID: 'conversation',
    expected: false,
  },
  {
    scenario: "no task's moment to a script of a blind check",
    actorID: 'assistant',
    askers: ['script-1', 'inbox-blind'],
    threadID: 'task-1',
    expected: false,
  },
  {
    scenario: 'nothing to an inbox that is unknown',
    actorID: 'assistant',
    askers: ['inbox-gone'],
    threadID: 'conversation',
    expected: false,
  },
])('it shows $scenario', async (row) => {
  const ctx = await setupTest();
  const isRead = await ctx.probeRead(row.actorID, row.askers, row.threadID);

  expect(isRead).toBe(row.expected);
});
