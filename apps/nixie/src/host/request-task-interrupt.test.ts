import { expect, test } from 'bun:test';
import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import { field } from '@heynixie/kernel';
import type { LongHostAnswer } from '@heynixie/local-server';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { requestTaskInterrupt } from './request-task-interrupt.ts';
import { runHostAction } from './run-host-action.ts';

interface TestTask {
  readonly name: string;
  readonly ongoing?: boolean;
}

async function setupTest() {
  const testHost = await startAssistantTestHost([], { isStoreInMemory: true });

  const you = testHost.nixie.you;

  const readProblem = async (taskID: string) => {
    const read = await you.act('tasks.read', { taskID: field.id('tasks.task').parse(taskID) });

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    return read.value.problem;
  };

  return {
    scripted: testHost.scripted,
    readProblem,
    createTask: async (input: TestTask) => {
      const created = await you.act('tasks.create', { ...input, brief: 'Water the beans.' });

      invariant(created.kind === 'done', `the task ended ${created.kind}`);

      return created.value.taskID;
    },
    interrupt: (taskID: string) =>
      requestTaskInterrupt(
        async (action: HostAction): Promise<LongHostAnswer<HostActionAnswer>> => {
          const answer = await runHostAction(testHost.nixie.hostCommands, action);

          invariant(answer !== null, `the host lends ${action.operation} to its commands`);

          return { kind: 'answered', answer };
        },
        { operation: 'tasks.read', input: { taskID } },
      ),
  };
}

test('it ends the turn that a one-off works on, unasked', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  ctx.scripted.push({ text: 'Watering.', gate: never });

  const taskID = await ctx.createTask({ name: 'Water the beans' });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const answer = await ctx.interrupt(taskID);

  await waitFor(async () => {
    const problem = await ctx.readProblem(taskID);

    expect(problem).toBe('It was interrupted. Send it a message to let it go on.');
  });

  expect(answer).toStrictEqual({
    kind: 'answered',
    answer: { kind: 'done', value: { kind: 'interrupted' } },
  });
});

test('it says that a task whose turn has ended works on nothing', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<void>().promise;

  ctx.scripted.push({ text: 'Watering.', gate: never });

  const taskID = await ctx.createTask({ name: 'Water the beans' });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  await ctx.interrupt(taskID);

  const again = await ctx.interrupt(taskID);

  expect(again).toStrictEqual({
    kind: 'answered',
    answer: {
      kind: 'refused',
      reason: 'not-working',
      detail: "The task isn't working now, so there is nothing to interrupt.",
    },
  });
});

test('it says that a task which never started works on nothing', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createTask({ name: 'Water the beans', ongoing: true });
  const answer = await ctx.interrupt(taskID);

  expect(answer).toStrictEqual({
    kind: 'answered',
    answer: {
      kind: 'refused',
      reason: 'not-working',
      detail: "The task isn't working now, so there is nothing to interrupt.",
    },
  });
});

test('it refuses an ID of no task in the words of the read', async () => {
  const ctx = await setupTest();
  const answer = await ctx.interrupt('pea-task');

  expect(answer).toStrictEqual({
    kind: 'answered',
    answer: { kind: 'refused', reason: 'not-found', detail: 'There is no task with that ID.' },
  });
});

test('it hands on why nixie gave no answer to the read, and interrupts nothing', async () => {
  const asked: string[] = [];

  const answer = await requestTaskInterrupt(
    (action) => {
      asked.push(action.operation);

      return Promise.resolve({ kind: 'not-running', detail: 'no socket' });
    },
    { operation: 'tasks.read', input: { taskID: 'bean-task' } },
  );

  expect({ answer, asked }).toStrictEqual({
    answer: { kind: 'not-running', detail: 'no socket' },
    asked: ['tasks.read'],
  });
});
