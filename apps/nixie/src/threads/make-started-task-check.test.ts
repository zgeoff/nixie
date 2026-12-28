import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { TaskStarter } from '@heynixie/tasks';
import { makeStartedTaskCheck } from './make-started-task-check.ts';

async function setupTest() {
  const host = await startTestHost({ features: [] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const inboxes = new Map([
    ['conversation', { agentID: 'usual', isBlind: false }],
    ['inbox-check', { agentID: 'usual', isBlind: false }],
    ['inbox-other', { agentID: 'usual', isBlind: false }],
    ['inbox-blind', { agentID: 'usual', isBlind: true }],
  ]);

  const calls = new Map([
    ['calls/booking', { kind: 'calls.call', state: 'open' as const, startedBy: 'conversation' }],
  ]);

  const starters = new Map<string, TaskStarter>([
    ['by-chat', { taskID: null, threadID: 'conversation' }],
    ['by-check', { taskID: null, threadID: 'inbox-check' }],
    ['by-blind', { taskID: null, threadID: 'inbox-blind' }],
    ['by-call', { taskID: null, threadID: 'calls/booking' }],
    ['by-gone', { taskID: null, threadID: 'inbox-gone' }],
    ['by-lost-call', { taskID: null, threadID: 'calls/lost' }],
    ['by-task', { taskID: 'by-chat', threadID: 'tasks/by-chat/monday' }],
  ]);

  const hasStartedTask = makeStartedTaskCheck({
    isInboxID: (threadID) => threadID === 'conversation' || threadID.startsWith('inbox-'),
    readInbox: (_wired, inboxID) => Promise.resolve(inboxes.get(inboxID) ?? null),
    readThread: (_wired, threadID) => Promise.resolve(calls.get(threadID) ?? null),
    readTaskStarter: (_wired, taskID) => Promise.resolve(starters.get(taskID) ?? null),
  });

  return {
    probe: (askingID: string, taskID: string) =>
      host.host.readPorts((wired) => hasStartedTask(wired, askingID, taskID)),
  };
}

test.each([
  ['the main chat a task that it asked for', 'conversation', 'by-chat', true],
  ['the main chat a task that a check asked for', 'conversation', 'by-check', false],
  ['the main chat a task that its own task asked for', 'conversation', 'by-task', false],
  ['a check a task that it asked for', 'inbox-check', 'by-check', true],
  ['a check a task that the main chat asked for', 'inbox-check', 'by-chat', false],
  ['a check a task that another check asked for', 'inbox-other', 'by-check', false],
  ['a blind check a task under its own name', 'inbox-blind', 'by-blind', false],
  ['a check that is unknown a task under its own name', 'inbox-gone', 'by-gone', false],
  [
    'a later start of a task what an earlier start asked for',
    'tasks/by-chat/friday',
    'by-task',
    true,
  ],
  ['a task one that the main chat asked for', 'tasks/by-task', 'by-chat', false],
  ['a call a task that its chat asked for', 'calls/booking', 'by-chat', true],
  ['the main chat a task that its call asked for', 'conversation', 'by-call', true],
  ['a call that is unknown a task under its own name', 'calls/lost', 'by-lost-call', false],
  ['the main chat a task that is unknown', 'conversation', 'gone', false],
])('it gives %s, by who asked: %s, %s', async (_scenario, askingID, taskID, expected) => {
  const ctx = await setupTest();
  const hasStarted = await ctx.probe(askingID, taskID);

  expect(hasStarted).toBe(expected);
});
