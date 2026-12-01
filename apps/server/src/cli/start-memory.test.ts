import { expect, test } from 'bun:test';
import { proposalsProjection } from '@heynixie/api';
import {
  defaultGateLimits,
  defaultOwnerPronouns,
  memoryProjections,
  startMemoryStore,
} from '@heynixie/memory';
import { buildMockWriteCaller } from '@heynixie/memory/test-utils';
import { buildStepRunID } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import { createTestTaskInState, startTestTasks } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';

interface RunningStep {
  readonly taskID: string;
  readonly stepRunID: string;
}

async function setupTest() {
  const tasks = await startTestTasks();

  const log = {
    ...tasks.context.log,
    projections: [...tasks.context.log.projections, ...memoryProjections, proposalsProjection],
  };

  const context = { ...tasks.context, log };

  const store = await startMemoryStore({
    log,
    definitions: context.definitions,
    gate: {
      check: () =>
        Promise.resolve({
          verdict: 'unsure',
          reason: 'no checker is wired',
          model: 'no-checker',
          failure: 'error',
        }),
      clock: tasks.clock,
      defaultZone: 'UTC',
      limits: defaultGateLimits,
      ownerName: 'the owner',
      ownerPronouns: defaultOwnerPronouns,
      getPromptsInForce: () => ({ snapshotHash: 'sha256:test', prompts: {} }),
    },
  });

  tasks.defer(() => store.stop());

  return {
    seed: {
      runningTask: async () => {
        const task = await createTestTaskInState(context, 'running');

        invariant(task.claim, 'a running task holds a claim');

        return { taskID: task.taskID, stepRunID: buildStepRunID(task.claim) };
      },
    },
    stopTask: (taskID: string) => writeTaskControl(context, { taskID, control: 'stop' }),
    rememberFromStep: (text: string, step: RunningStep) =>
      store.writes.remember({
        text,
        caller: buildMockWriteCaller({
          origin: 'task',
          thread: step.taskID,
          taskID: step.taskID,
          stepRunID: step.stepRunID,
        }),
      }),
    listPending: () => store.proposals.listPending(),
  };
}

test('it opens a proposal for a call of a step that still holds its lease', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.runningTask();
  const outcome = await ctx.rememberFromStep('Keeps a rowing boat at the lake', step);

  expect(outcome).toStrictEqual({
    status: 'proposed',
    proposalID: expect.toBeString(),
    shortID: expect.toBeString(),
    reason: 'no_quote',
    merged: false,
  });
});

test('it refuses the proposal of a call that runs on after its task stopped', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.runningTask();

  await ctx.stopTask(step.taskID);

  const [settled] = await Promise.allSettled([
    ctx.rememberFromStep('Keeps a rowing boat at the lake', step),
  ]);

  expect(settled).toMatchObject({ status: 'rejected', reason: { code: 'STEP_ENDED' } });
});

test('it opens no proposal for a call that runs on after its task stopped', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.runningTask();

  await ctx.stopTask(step.taskID);
  await ctx.rememberFromStep('Keeps a rowing boat at the lake', step).catch(() => null);

  const pending = await ctx.listPending();

  expect(pending).toStrictEqual([]);
});
