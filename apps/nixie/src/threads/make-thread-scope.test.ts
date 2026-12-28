import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeThreadScope } from './make-thread-scope.ts';

async function setupTest() {
  const host = await startTestHost({ features: [] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const inboxes: Readonly<Record<string, { agentID: string; isBlind: boolean }>> = {
    'inbox-chat': { agentID: 'usual', isBlind: false },
    'inbox-blind': { agentID: 'usual', isBlind: true },
  };

  const readScope = makeThreadScope({
    isInboxID: (threadID) => threadID.startsWith('inbox-'),
    readInbox: (_wired, inboxID) => Promise.resolve(inboxes[inboxID] ?? null),
  });

  return {
    readScope: (threadID: string) => host.host.readPorts((wired) => readScope(wired, threadID)),
  };
}

test.each([
  { threadID: 'inbox-chat', expected: 'conversation' },
  { threadID: 'inbox-blind', expected: 'blind' },
  { threadID: 'inbox-gone', expected: 'blind' },
  { threadID: 'task-1', expected: 'other' },
])('it gives $threadID the $expected scope', async (row) => {
  const ctx = await setupTest();
  const scope = await ctx.readScope(row.threadID);

  expect<string>(scope).toBe(row.expected);
});
