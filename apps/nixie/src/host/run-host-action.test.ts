import { expect, test } from 'bun:test';
import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { runHostAction } from './run-host-action.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([]);

  const you = testHost.nixie.you;

  return {
    stop: () => testHost.nixie.stop({ graceMs: 0 }),
    act: (operation: string, input: HostAction['input'] = {}) =>
      runHostAction(testHost.nixie.hostCommands, { operation, input }),
    script: testHost.scripted.push,
    createTask: async (limits: { readonly turns?: number } = {}) => {
      const created = await you.act('tasks.create', {
        name: 'Water the beans',
        brief: 'Water the beans.',
        limits,
      });

      invariant(created.kind === 'done', `the task ended ${created.kind}`);

      return created.value.taskID;
    },
    readTaskState: async (taskID: string) => {
      const listed = await you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value.tasks.find((task) => task.taskID === taskID)?.state;
    },
    readHolds: async () => {
      const status = await you.act('kernel.status', {});

      invariant(status.kind === 'done', `the status ended ${status.kind}`);

      return status.value.holds.map((hold) => hold.subject);
    },
  };
}

test('it pauses nixie unasked, and resumes it', async () => {
  const ctx = await setupTest();
  const paused = await ctx.act('kernel.pause');
  const held = await ctx.readHolds();
  const resumed = await ctx.act('kernel.resume');
  const free = await ctx.readHolds();

  expect({ paused, held: held.length, resumed, free }).toStrictEqual({
    paused: { kind: 'done', value: null },
    held: 1,
    resumed: { kind: 'done', value: null },
    free: [],
  });
});

test('it holds one task alone', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask();

  const only = { type: 'tasks.task', id: taskID };

  await ctx.act('kernel.pause', { only });

  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual([only]);
});

test('it stops one task unasked', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask();
  const stopped = await ctx.act('tasks.stop', { taskID });

  expect(stopped).toMatchObject({ kind: 'done', value: { kind: 'stopped' } });
});

test('it raises the limit of a held task unasked', async () => {
  const ctx = await setupTest();

  ctx.script({
    toolUses: [{ name: 'time_now', input: {} }],
    when: (request) => request.system.startsWith('You are the task'),
  });

  const taskID = await ctx.createTask({ turns: 1 });

  await waitFor(async () => {
    const state = await ctx.readTaskState(taskID);

    expect(state).toBe('limited');
  });

  const raised = await ctx.act('tasks.raise-limits', { taskID, turns: 5 });

  expect(raised).toStrictEqual({
    kind: 'done',
    value: { kind: 'raised', limits: { turns: 5, dollars: null } },
  });
});

test('it reads what the last restore cut, which is nothing for a store never restored', async () => {
  const ctx = await setupTest();
  const read = await ctx.act('threads.read-restored');

  expect(read).toStrictEqual({ kind: 'done', value: null });
});

test('it refuses a stop of no task in the words of the operation', async () => {
  const ctx = await setupTest();
  const refused = await ctx.act('tasks.stop', { taskID: 'pea-task' });

  expect(refused).toStrictEqual({
    kind: 'refused',
    reason: 'refused',
    detail: 'There is no task with that ID.',
  });
});

test.each([
  'devices.sign-out-all',
  'log.export',
  'conversation.post',
  'spending.set-allowance',
  '',
])('it runs nothing for %p, which no host command names', async (operation) => {
  const ctx = await setupTest();
  const ran = await ctx.act(operation);

  expect(ran).toBeNull();
});

test('it says that nothing ran, and to run it again, once nixie has stopped', async () => {
  const ctx = await setupTest();

  await ctx.stop();

  const stopped = await ctx.act('spending.read');

  expect(stopped).toStrictEqual({
    kind: 'refused',
    reason: 'stopped',
    detail: 'nixie stopped before it ran this command. Run it again once nixie has started.',
  });
});

test('it says that part may have run, and what to check, when nixie stopped after the action began', async () => {
  const stopped = await runHostAction(
    { actByName: () => Promise.resolve({ kind: 'stopped', hasBegun: true }) },
    { operation: 'spending.read', input: {} },
  );

  expect(stopped).toStrictEqual({
    kind: 'unfinished',
    detail:
      "nixie stopped partway through this command, so part of it may have run, and nixie won't finish it on its own. Once nixie has started, check what the command was meant to change before you run it again.",
  });
});

test.each<[string, ActionResult, HostActionAnswer]>([
  [
    'is still sending',
    { kind: 'sending', actionID: toTagged('action-1'), sendID: toTagged('send-1') },
    {
      kind: 'unfinished',
      detail:
        'nixie is still sending it. Look for the result in Activity in the web app before you run the command again.',
    },
  ],
  [
    'sent',
    {
      kind: 'sent',
      actionID: toTagged('action-1'),
      outcome: { kind: 'done', sent: { post: 'p-1' }, confirmedBy: null },
    },
    { kind: 'done', value: { post: 'p-1' } },
  ],
  [
    'could not send',
    {
      kind: 'sent',
      actionID: toTagged('action-1'),
      outcome: { kind: 'failed', reason: 'the post is shut' },
    },
    {
      kind: 'refused',
      reason: 'failed',
      detail: "nixie couldn't send it, and nothing went out. The reason: the post is shut",
    },
  ],
  [
    'failed to send, though a try may have gone',
    {
      kind: 'sent',
      actionID: toTagged('action-1'),
      outcome: { kind: 'failed', reason: 'cut off', mayHaveGone: true },
    },
    {
      kind: 'unfinished',
      detail:
        "nixie won't try this again, and doesn't know whether it went through. Check before you run the command again.",
    },
  ],
  [
    'called off, though a try may have gone',
    {
      kind: 'sent',
      actionID: toTagged('action-1'),
      outcome: { kind: 'abandoned', by: 'stop', mayHaveGone: true },
    },
    {
      kind: 'unfinished',
      detail:
        "nixie won't try this again, and doesn't know whether it went through. Check before you run the command again.",
    },
  ],
  [
    'called off before it went',
    { kind: 'sent', actionID: toTagged('action-1'), outcome: { kind: 'abandoned', by: 'stop' } },
    {
      kind: 'refused',
      reason: 'abandoned',
      detail: 'this was called off before nixie sent it, so nothing went out.',
    },
  ],
  [
    'heard no answer about',
    { kind: 'sent', actionID: toTagged('action-1'), outcome: { kind: 'unknown', attempts: 1 } },
    {
      kind: 'unfinished',
      detail:
        "nixie doesn't know yet whether it went through. Look in Approvals and Activity in the web app before you run the command again.",
    },
  ],
])('it says what may have gone out, for a send that nixie %s', async (_name, result, answer) => {
  const ran = await runHostAction(
    { actByName: () => Promise.resolve(result) },
    { operation: 'spending.read', input: {} },
  );

  expect(ran).toStrictEqual(answer);
});
