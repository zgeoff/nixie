import { expect, test } from 'bun:test';
import type { HostAction } from '@heynixie/contract/host';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { runHostAction } from './run-host-action.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([]);

  const nixie = testHost.nixie;

  return {
    act: (operation: string, input: HostAction['input'] = {}) =>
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

test('it stops one task unasked', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask();
  const stopped = await ctx.act('tasks.stop', { taskID });

  expect(stopped).toMatchObject({ kind: 'done', value: { kind: 'stopped' } });
});

test('it reads what the last restore cut, which is nothing for a store never restored', async () => {
  const ctx = await setupTest();
  const read = await ctx.act('threads.read-restored');

  expect(read).toStrictEqual({ kind: 'done', value: null });
});

test.each([
  [
    'a stop of no task',
    'tasks.stop',
    { taskID: 'pea-task' },
    { reason: 'not-found', detail: 'There is no task with that ID.' },
  ],
  [
    'a pause of no task',
    'kernel.pause',
    { only: { type: 'tasks.task', id: 'pea-task' } },
    {
      reason: 'unknown-subject',
      detail: "nixie knows no tasks.task pea-task, so it can't pause or resume it.",
    },
  ],
  [
    'a raise of no task',
    'tasks.raise-limits',
    { taskID: 'pea-task', turns: 4 },
    { reason: 'not-found', detail: 'nothing has that ID' },
  ],
])('it refuses %s in the words of the operation', async (_name, operation, input, refusal) => {
  const ctx = await setupTest();
  const refused = await ctx.act(operation, input);

  expect(refused).toStrictEqual({ kind: 'refused', ...refusal });
});

test.each([
  'devices.sign-out-all',
  'log.export',
  'Kernel.Pause',
  'kernel.pause ',
  'conversation.post',
])('it runs nothing for %p, which no host command names', async (operation) => {
  const ctx = await setupTest();
  const ran = await ctx.act(operation);

  expect(ran).toStrictEqual({
    kind: 'refused',
    reason: 'unknown-action',
    detail: `no command runs ${operation}`,
  });
});
