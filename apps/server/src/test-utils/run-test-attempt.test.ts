import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actionsProjection } from '@heynixie/actions';
import { readTestActions } from '@heynixie/actions/test-utils';
import { logProjections } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { tasksProjections } from '@heynixie/tasks/task';
import {
  buildTestDefinitionReaders,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { makeQueueCheckStep } from '../queue/make-queue-check-step';
import { buildActions } from '../test/build-actions';
import { createTestStep } from './create-test-step';
import { runTestAttempt } from './run-test-attempt';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-run-test-attempt-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const context = {
    log: {
      writer,
      deploymentKey,
      projections: [...logProjections, ...tasksProjections, actionsProjection],
    },
    clock: createFakeClock({ startMs: 1_000_000 }),
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    runSettings: buildTestRunSettings(),
    ...buildTestDefinitionReaders(),
    runners: buildTestTaskRunners(),
  };

  const log = mock(() => {});
  const actions = buildActions(context, { log, ownerName: 'the owner', testProviderURL: null });

  return {
    context,
    log,
    connectors: actions.connectors,
    runStep: actions.trackSteps(
      makeQueueCheckStep({
        context,
        queue: actions.queue,
        makeDecide: (findDeclaration) => readStarterDecisionPoint(findDeclaration),
        tool: actions.logConnector.tool,
        textValues: testToolTextValues,
      }),
    ),
  };
}

test('it runs the queued action through its connector', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const inbox = await writeInboxRecords(ctx.context, [
    {
      kind: 'task.wake',
      definitions: { snapshotHash: 'sha256:test' },
      thread: step.taskID,
      payload: { at: 1_000_000 },
    },
  ]);

  await ctx.runStep({ ...step, inbox });

  await runTestAttempt(ctx.context, ctx.connectors);

  const actions = await readTestActions(ctx.context.log.writer);

  expect(actions.map((action) => action.status)).toStrictEqual(['done']);

  expect(ctx.log).toHaveBeenCalledExactlyOnceWith('action.logged', {
    actionID: actions[0]?.actionID,
    attempt: 1,
  });
});

test('it throws when no queued action is claimable', async () => {
  const ctx = await setupTest();

  const attempt = runTestAttempt(ctx.context, ctx.connectors);

  await attempt.catch(() => {});

  expect(attempt).rejects.toThrowWithMessage(Error, 'no queued action was claimable');
});
