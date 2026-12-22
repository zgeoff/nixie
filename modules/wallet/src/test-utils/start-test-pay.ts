import { createAllowedAction, createApprovedAction } from '@heynixie/actions';
import { createTestStep } from '@heynixie/actions/test-utils';
import type { DatedRate, RateSource } from '@heynixie/budgets';
import type { ActionAttempt } from '@heynixie/connectors/connector';
import type { JSONObject } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { Prepared, ToolRun } from '@heynixie/tools/definition';
import { startTestComputer, startTestVault } from '@heynixie/vault/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { walletRecordTopics } from '../record/wallet-record-topics';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { buildWalletTools } from '../tool/build-wallet-tools';
import type { WalletContext } from '../types';

export interface TestPayOptions {
  // the total that the stand-in checkout shows, as `8.00 EUR`, or null for none
  readonly pageTotal: string | null;

  // the rates the source gives, by `FROM:TO`; a pair that is absent has no rate
  readonly rates: Readonly<Record<string, DatedRate>>;
}

export interface TestCardFields {
  readonly label: string;
}

// The wallet's tools over a test vault, a card that the vault holds and a stand-in guest that shows
// a checkout. A test prepares a call as the decision point does and reads what the prepare step
// said about the card and the total.
export async function startTestPay(options: TestPayOptions) {
  const clock = createFakeClock({ startMs: Date.now() });

  const api = await startTestVault(undefined, {
    writerClock: clock,
    projections: [walletPurchasesProjection],
    recordTopics: [walletRecordTopics],
  });

  const context: WalletContext = {
    log: api.context.log,
    clock: api.context.clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  };

  api.vault.bindCards(true);

  const guest = await startTestComputer(
    { writer: api.writer },
    {
      origin: 'https://shop.example.org',
      url: 'https://shop.example.org/checkout',
      pageTotal: options.pageTotal,
      fillReply: {
        kind: 'fill-refused',
        ok: false,
        reason: 'failed',
        origin: null,
        hasFilled: false,
        stoppedAt: 'checks',
        report: null,
      },
    },
  );

  const rates: RateSource = {
    readRate: (from, to) => Promise.resolve(options.rates[`${from}:${to}`] ?? null),
  };

  const wallet = buildWalletTools({
    context,
    readEntries: () => api.vault.readEntries(),
    pay: { service: api.vault, computer: guest.options, rates, conversionMargin: 0.03 },
  });

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: wallet.tools.map((tool) => tool.name),
    model: { model: 'm', profile: 'p' },
  };

  const addCard = async (fields: TestCardFields) => {
    const added = await api.vault.addCard({
      label: fields.label,
      secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
      group: undefined,
      guard: () => Promise.resolve(true),
    });

    invariant(added.kind === 'added', 'the card was added');

    return added.account;
  };

  const preparePay = (input: JSONObject) => {
    const tool = wallet.tools.find((candidate) => candidate.name === 'wallet.pay');

    invariant(tool?.prepare, 'wallet.pay has a prepare step');

    return tool.prepare(input, { run });
  };

  // queues a prepared call as a rule allowed it, under the hash the endpoint gives it, and returns
  // the attempt the action queue would run
  const queuePay = async (input: JSONObject, prepared: Prepared): Promise<ActionAttempt> => {
    const actionHash = buildActionHash({
      tool: 'wallet.pay',
      input,
      destinations: [...prepared.destinations],
      deadlineAt: null,
      expectURL: prepared.expectURL,
      expectWindow: prepared.expectWindow,
    });

    const step = await createTestStep(api.context);

    const queued = await createAllowedAction(api.context, {
      step,
      tool: 'wallet.pay',
      actionHash,
      arguments: input,
      decision: { outcome: 'allow', stage: 4, rule: { id: 'allow-spending', revision: 1 } },
      effects: ['spend'],
      callSequence: 1,
    });

    return {
      actionID: queued.actionID,
      tool: 'wallet.pay',
      arguments: input,
      snapshotHash: 'sha256:test',
      attempt: 1,
      idempotencyKey: `key-${queued.actionID}`,
      destinations: [...prepared.destinations],
      actionHash,
      deadlineAt: null,
    };
  };

  // queues a prepared call as the user's approval does, with the newest record standing for the
  // call record that follows the prepare step, and returns the attempt the action queue would run
  const queueApprovedPay = async (
    input: JSONObject,
    prepared: Prepared,
  ): Promise<ActionAttempt> => {
    const actionHash = buildActionHash({
      tool: 'wallet.pay',
      input,
      destinations: [...prepared.destinations],
      deadlineAt: null,
      expectURL: prepared.expectURL,
      expectWindow: prepared.expectWindow,
    });

    const step = await createTestStep(api.context);

    const actionID = crypto.randomUUID();

    await withWriteTransaction(api.context.log.writer, async (tx) => {
      const newest = await tx
        .$extendTables<{ records: { sequence: number } }>()
        .selectFrom('records')
        .select((builder) => builder.fn.max('sequence').as('sequence'))
        .executeTakeFirstOrThrow();

      await createApprovedAction(tx, api.context, {
        proposalID: actionID,
        taskID: step.lease.workID,
        stepKey: step.stepKey,
        tool: 'wallet.pay',
        effects: ['spend'],
        actionHash,
        arguments: input,
        callSequence: newest.sequence,
        riskClass: 'always_ask',
        deadlineAt: null,
        runsInStep: false,
      });
    });

    return {
      actionID,
      tool: 'wallet.pay',
      arguments: input,
      snapshotHash: 'sha256:test',
      attempt: 1,
      idempotencyKey: `key-${actionID}`,
      destinations: [...prepared.destinations],
      actionHash,
      deadlineAt: null,
    };
  };

  const runAttempt = (attempt: ActionAttempt) => {
    invariant(wallet.connector, 'the wallet pays through its connector');

    return wallet.connector.run(attempt);
  };

  return {
    api,
    context,
    guest,
    wallet,
    addCard,
    preparePay,
    queuePay,
    queueApprovedPay,
    runAttempt,
  };
}
