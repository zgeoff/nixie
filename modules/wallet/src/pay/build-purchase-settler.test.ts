import { expect, onTestFinished, test } from 'bun:test';
import { actionSettlers, writeUnknownAnswer } from '@heynixie/actions';
import { buildActionSeeder, createTestStep, startTestActions } from '@heynixie/actions/test-utils';
import { registerRecordTopics, withWriteTransaction } from '@heynixie/log/records';
import { walletRecordTopics } from '../record/wallet-record-topics';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import type { WalletContext, WalletTables } from '../types';
import { buildPurchaseSettler } from './build-purchase-settler';
import { writePurchaseSubmitting } from './write-purchase-submitting';

async function setupTest() {
  const actions = await startTestActions();

  registerRecordTopics(actions.writer, walletRecordTopics);

  const log = {
    ...actions.context.log,
    projections: [...actions.context.log.projections, walletPurchasesProjection],
  };

  const context: WalletContext = {
    log,
    clock: actions.clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  };

  const settler = buildPurchaseSettler(context);

  actionSettlers.add('wallet', settler);

  onTestFinished(() => {
    actionSettlers.clear();
  });

  const step = await createTestStep({ ...actions.context, log });

  const seeder = buildActionSeeder({ context: { ...actions.context, log } });

  const action = await seeder.unknownAction({
    step,
    tool: 'wallet.pay',
    arguments: { item: 'one font licence' },
  });

  const submitting = {
    actionID: action.action_id,
    attempt: action.attempt_count,
    purchase: 'pq3z8w1n5v',
    amountMicros: 8_000_000,
    currency: 'EUR',
    chargedMicros: 8_981_600,
    rate: '1.09 on 2026-12-04',
    merchant: 'fonts.example.com',
    approval: 'lift',
    card: 'fingerprint-of-a-card',
    repeats: null,
  } as const;

  return {
    context,
    settler,
    action,
    writeSubmitting: () => writePurchaseSubmitting(context, { taskID: action.task_id, submitting }),
    writeEarlierSubmitting: (index: number) =>
      writePurchaseSubmitting(context, {
        taskID: action.task_id,
        submitting: {
          ...submitting,
          actionID: `earlier-${String(index)}`,
          purchase: `e${String(index)}`,
        },
      }),
    attempt: {
      actionID: action.action_id,
      taskID: action.task_id,
      tool: 'wallet.pay',
      attempt: action.attempt_count,
    },
    answer: (choice: 'happened' | 'drop' | 'didnt_happen') =>
      withWriteTransaction(actions.writer, (tx) =>
        writeUnknownAnswer(
          tx,
          { ...actions.context, log },
          {
            actionID: action.action_id,
            choice,
            identityID: 'laptop',
          },
        ),
      ),
    readPurchases: () =>
      actions.writer.db
        .$extendTables<WalletTables>()
        .selectFrom('wallet_purchases')
        .select(['purchase', 'page_total_micros', 'charged_micros', 'approval'])
        .execute(),
  };
}

test('it says an attempt with no submitting record never reached the checkout', async () => {
  const ctx = await setupTest();

  const isNotReached = await ctx.settler.probeNotReached(
    ctx.context.log,
    ctx.context.log.writer.db,
    ctx.attempt,
  );

  expect(isNotReached).toBe(true);
});

test('it says an attempt that wrote its submitting record may have reached the checkout', async () => {
  const ctx = await setupTest();

  await ctx.writeSubmitting();

  const isNotReached = await ctx.settler.probeNotReached(
    ctx.context.log,
    ctx.context.log.writer.db,
    ctx.attempt,
  );

  expect(isNotReached).toBe(false);
});

test('it refuses a retry of an attempt that wrote its submitting record', async () => {
  const ctx = await setupTest();

  await ctx.writeSubmitting();

  const isRefused = await ctx.settler.probeRetryRefused(
    ctx.context.log,
    ctx.context.log.writer.db,
    ctx.attempt,
  );

  expect(isRefused).toBe(true);
});

test('it refuses a retry of an attempt whose submitting record follows 1000 earlier ones of its task', async () => {
  const ctx = await setupTest();

  for (let index = 0; index < 1000; index += 1) {
    await ctx.writeEarlierSubmitting(index);
  }

  await ctx.writeSubmitting();

  const isRefused = await ctx.settler.probeRetryRefused(
    ctx.context.log,
    ctx.context.log.writer.db,
    ctx.attempt,
  );

  expect(isRefused).toBe(true);
});

test('it allows a retry of an attempt that wrote no submitting record', async () => {
  const ctx = await setupTest();

  const isRefused = await ctx.settler.probeRetryRefused(
    ctx.context.log,
    ctx.context.log.writer.db,
    ctx.attempt,
  );

  expect(isRefused).toBe(false);
});

test.each(['happened', 'drop'] as const)(
  'it writes the purchase from the submitting record, with the page total unknown, on %s',
  async (choice) => {
    const ctx = await setupTest();

    await ctx.writeSubmitting();
    await ctx.answer(choice);

    const purchases = await ctx.readPurchases();

    expect(purchases).toStrictEqual([
      {
        purchase: 'pq3z8w1n5v',
        page_total_micros: null,
        charged_micros: 8_981_600,
        approval: 'lift',
      },
    ]);
  },
);

test('it writes no purchase when the user says it did not happen', async () => {
  const ctx = await setupTest();

  await ctx.writeSubmitting();
  await ctx.answer('didnt_happen');

  const purchases = await ctx.readPurchases();

  expect(purchases).toStrictEqual([]);
});

test('it writes no purchase for an attempt that wrote no submitting record', async () => {
  const ctx = await setupTest();

  await ctx.answer('happened');

  const purchases = await ctx.readPurchases();

  expect(purchases).toStrictEqual([]);
});
