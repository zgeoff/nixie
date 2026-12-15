import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildStepRunID } from '@heynixie/tasks/runner';
import { writeTaskControl } from '@heynixie/tasks/task';
import {
  buildTestRunSettings,
  buildTestTaskRunners,
  createTestTaskInState,
} from '@heynixie/tasks/test-utils';
import type { ToolRun } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import { createServerContext } from '../server/create-server-context';
import { startTestLog } from '../test-utils/start-test-log';
import { requireStepHeld } from './require-step-held';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-step-held-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const started = await startTestLog(dataDir);

  stack.defer(() => started.writer.stop());

  const server = await createServerContext(started.writer, started.deploymentKey, {
    bodyFieldReaders: [],
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'UTC',
    features: [],
    runners: buildTestTaskRunners(),
  });

  const context = server.apiContext;
  const root = join(dataDir, 'definitions');

  await mkdir(root);
  await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: context.log,
    source: createPathSource({ directory: root }),
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  invariant(seeded.status === 'seeded', 'the definitions seed');

  server.inForce.set(seeded.inForce);

  return {
    context,
    seed: {
      runningTaskStep: async () => {
        const task = await createTestTaskInState(context, 'running');

        invariant(task.claim, 'a running task holds a claim');

        return { taskID: task.taskID, stepRunID: buildStepRunID(task.claim) };
      },
    },
    stopTask: (taskID: string) => writeTaskControl(context, { taskID, control: 'stop' }),
    requireStepHeld: async (run: Pick<ToolRun, 'thread' | 'stepRunID'>): Promise<void> => {
      await withWriteTransaction(context.log.writer, async (tx) => {
        await requireStepHeld(tx, run, context.clock.now());
      });
    },
  };
}

test('it accepts a call of a step that holds its lease', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.runningTaskStep();

  const [held] = await Promise.allSettled([
    ctx.requireStepHeld({ thread: step.taskID, stepRunID: step.stepRunID }),
  ]);

  expect(held).toStrictEqual({ status: 'fulfilled', value: undefined });
});

test('it accepts a call of a run that has no step', async () => {
  const ctx = await setupTest();
  const [held] = await Promise.allSettled([ctx.requireStepHeld({ thread: 'conversation' })]);

  expect(held).toStrictEqual({ status: 'fulfilled', value: undefined });
});

test('it refuses a call of a step whose task the owner stopped', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.runningTaskStep();

  await ctx.stopTask(step.taskID);

  const [held] = await Promise.allSettled([
    ctx.requireStepHeld({ thread: step.taskID, stepRunID: step.stepRunID }),
  ]);

  expect(held).toMatchObject({
    status: 'rejected',
    reason: { message: expect.stringMatching(/has ended/u) },
  });
});
