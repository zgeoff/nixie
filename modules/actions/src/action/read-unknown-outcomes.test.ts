import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { buildActionSeeder } from '../test-utils/build-action-seeder';
import { buildStubConnector } from '../test-utils/build-stub-connector';
import { claimTestAction } from '../test-utils/claim-test-action';
import { createTestStep } from '../test-utils/create-test-step';
import { startTestActions } from '../test-utils/start-test-actions';
import { readUnknownOutcomes } from './read-unknown-outcomes';
import { runActionAttempt } from './run-action-attempt';

async function setupTest() {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  return { ...actions, step, seed: buildActionSeeder(actions) };
}

test('it omits attempts made after the state shown on the approval card', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.unknownAction({ step: ctx.step });

  const log = ctx.context.log;

  // Keep the action row at the version the reader saw before the next attempt.
  await writeRecords({ ...log, projections: [] }, [
    {
      kind: 'action.attempt_started',
      thread: action.task_id,
      definitions: ctx.context.definitions(),
      payload: { actionID: action.action_id, attempt: 2 },
    },
  ]);

  const outcomes = await readUnknownOutcomes(log);

  expect(outcomes).toMatchObject([{ actionID: action.action_id, attempts: [{ attempt: 1 }] }]);
});

test('it shows the provider check even after a thousand unrelated attempts in the same thread', async () => {
  const ctx = await setupTest();
  const action = await ctx.seed.action({ step: ctx.step, tool: 'test.send' });

  const stub = buildStubConnector(() => ({ kind: 'ambiguous', reason: 'no response' }), {
    reconcile: { kind: 'check', tool: action.tool },
    answerCheck: () => ({ kind: 'inconclusive' }),
  });

  const runner = { holder: 'worker', leaseMs: 60_000 };
  const options = { connectors: new Map([[action.tool, stub.connector]]), leaseMs: runner.leaseMs };

  const first = await claimTestAction(ctx.context, runner);

  await runActionAttempt(ctx.context, first, options);

  await writeRecords(
    ctx.context.log,
    Array.from({ length: 1000 }, () => ({
      kind: 'action.attempt_started' as const,
      thread: action.task_id,
      definitions: ctx.context.definitions(),
      payload: { actionID: crypto.randomUUID(), attempt: 1 },
    })),
  );

  ctx.clock.advance(60_000);

  const check = await claimTestAction(ctx.context, runner);

  await runActionAttempt(ctx.context, check, options);

  const outcomes = await readUnknownOutcomes(ctx.context.log);

  expect(outcomes).toMatchObject([
    {
      actionID: action.action_id,
      attempts: [{ attempt: 1, at: expect.any(Number) }],
      checks: [{ answer: 'inconclusive', at: expect.any(Number) }],
    },
  ]);
});
