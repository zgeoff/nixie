import { expect, test } from 'bun:test';
import type { ActAnswer } from '@heynixie/contract/host';
import type { ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { runHostAction } from './run-host-action.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([]);

  const nixie = testHost.nixie;

  return {
    stop: () => testHost.nixie.stop({ graceMs: 0 }),
    act: (operation: string, input: Readonly<Record<string, unknown>> = {}) =>
      runHostAction(nixie.hostCommands, { operation, input }),
    createTask: async () => {
      const created = await nixie.you.act('tasks.create', {
        name: 'Water the beans',
        brief: 'Water the beans.',
      });

      invariant(created.kind === 'done', `the task ended ${created.kind}`);

      return created.value.taskID;
    },
    readHolds: async () => {
      const status = await nixie.you.act('kernel.status', {});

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

test('it lists the open tasks, and stops one unasked', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask();
  const listed = await ctx.act('tasks.list');
  const stopped = await ctx.act('tasks.stop', { taskID });
  const left = await ctx.act('tasks.list');

  expect({ listed, stopped, left }).toMatchObject({
    listed: { kind: 'done', value: { tasks: [{ taskID, name: 'Water the beans' }] } },
    stopped: { kind: 'done', value: { kind: 'stopped' } },
    left: { kind: 'done', value: { tasks: [] } },
  });
});

test('it reads what the last restore cut, which is nothing for a store never restored', async () => {
  const ctx = await setupTest();
  const read = await ctx.act('threads.read-restored');

  expect(read).toStrictEqual({ kind: 'done', value: null });
});

test.each([
  ['a stop of no task', 'tasks.stop', { taskID: 'pea-task' }, 'There is no task with that ID.'],
  [
    'a pause of no task',
    'kernel.pause',
    { only: { type: 'tasks.task', id: 'pea-task' } },
    "nixie knows no tasks.task pea-task, so it can't pause or resume it.",
  ],
  [
    'a raise of no task',
    'tasks.raise-limits',
    { taskID: 'pea-task', turns: 4 },
    'There is no task with that ID.',
  ],
])('it refuses %s in the words of the operation', async (_name, operation, input, detail) => {
  const ctx = await setupTest();
  const refused = await ctx.act(operation, input);

  expect(refused).toStrictEqual({ kind: 'refused', detail });
});

test.each([
  'devices.sign-out-all',
  'log.export',
  'Kernel.Pause',
  'kernel.pause ',
  'conversation.post',
  'spending.set-allowance',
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

test.each<[string, ActionResult, ActAnswer]>([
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
    { kind: 'refused', detail: 'this was called off before nixie sent it, so nothing went out.' },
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
