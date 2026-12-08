import { expect, onTestFinished, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildMockPurchaseCall } from '../test-utils/build-mock-purchase-call';
import { buildStubConnector } from '../test-utils/build-stub-connector';
import { claimTestAction } from '../test-utils/claim-test-action';
import { createTestStep } from '../test-utils/create-test-step';
import { readTestAction } from '../test-utils/read-test-action';
import { startTestActions } from '../test-utils/start-test-actions';
import type { UnknownChoice } from '../types';
import { actionSettlers } from './action-settlers';
import { createAllowedAction } from './create-allowed-action';
import { runActionAttempt } from './run-action-attempt';
import { writeUnknownAnswer } from './write-unknown-answer';

// A purchase of 4 dollars, whose attempt ended with an unknown outcome
async function setupTest() {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  const answered: string[] = [];

  await createAllowedAction(actions.context, buildMockPurchaseCall(step, 4_000_000));

  const lease = await claimTestAction(actions.context, { holder: 'runner-a', leaseMs: 60_000 });

  const stub = buildStubConnector(() => ({ kind: 'ambiguous', reason: 'the connection dropped' }));

  await runActionAttempt(actions.context, lease, {
    connectors: new Map([['test.buy', stub.connector]]),
    leaseMs: 60_000,
  });

  actionSettlers.add('test', {
    probeNotReached: () => Promise.resolve(false),
    probeUnconfirmed: () => Promise.resolve(false),
    writeUnconfirmed: () => Promise.resolve(),
    probeRetryRefused: () => Promise.resolve(false),
    writeAnswered: (_tx, _log, answer) => {
      answered.push(answer.choice);

      return Promise.resolve();
    },
  });

  onTestFinished(() => {
    actionSettlers.clear();
  });

  const action = await readTestAction(actions.writer, lease.workID);

  return {
    ...actions,
    answered,
    answer: (choice: UnknownChoice) =>
      withWriteTransaction(actions.writer, (tx) =>
        writeUnknownAnswer(tx, actions.context, {
          actionID: action.action_id,
          choice,
          identityID: 'laptop',
        }),
      ),
    readStatus: async () => {
      const read = await readTestAction(actions.writer, action.action_id);

      return read.status;
    },
  };
}

test.each([
  { choice: 'didnt_happen', status: 'failed' },
  { choice: 'drop', status: 'failed' },
  { choice: 'happened', status: 'done' },
] as const)('it settles a purchase as $status on $choice', async (row) => {
  const ctx = await setupTest();

  await ctx.answer(row.choice);

  const status = await ctx.readStatus();

  expect(status).toBe(row.status);
});

test.each([
  { choice: 'happened', answered: ['happened'] },
  { choice: 'drop', answered: ['drop'] },
  { choice: 'didnt_happen', answered: [] },
  { choice: 'retry', answered: [] },
] as const)('it asks the settlers to write what $choice leaves behind', async (row) => {
  const ctx = await setupTest();

  await ctx.answer(row.choice);

  expect(ctx.answered).toStrictEqual([...row.answered]);
});
