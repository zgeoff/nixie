import { expect, onTestFinished, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { budgetProjections, chargeBudgetsInTransaction } from '@heynixie/budgets';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { featureBudgets } from '@heynixie/policy/budget';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import type { ListedEntry } from '@heynixie/vault';
import { walletBudgetsProjection } from '../store/wallet-budgets-projection';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { seedPurchase, startTestWallet } from '../test-utils';
import { buildWalletReadTool } from './build-wallet-read-tool';

test('it lists a purchase with its item, amounts and approval, and a repeating one as a subscription', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { repeats: 'monthly', approval: 'approval-1' });

  const outcome = await wallet.callTool('wallet.read', {});

  const purchase = {
    purchase: 'pq3z8w1n5v',
    at: expect.stringMatching(/^2026-10-16T/u),
    merchant: 'fonts.example.com',
    amount: '8.00 EUR',
    charged: '8.98 USD',
    approval: 'owner',
    repeats: 'monthly',
  };

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      purchases: [{ ...purchase, item: 'one font licence' }],
      subscriptions: [
        {
          purchase: 'pq3z8w1n5v',
          merchant: 'fonts.example.com',
          item: 'one font licence',
          repeats: 'monthly',
          charged: '8.98 USD',
        },
      ],
      next: null,
    },
  });
});

test('it keeps the result without the items in the record of the call', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { repeats: 'monthly' });

  const outcome = await wallet.callTool('wallet.read', {});

  const record = outcome.status === 'ok' ? outcome.record : null;

  expect(JSON.stringify(record)).not.toContain('one font licence');
});

test('it reads [forgotten] for the item of a forgotten purchase and keeps its amounts', async () => {
  const wallet = await startTestWallet();
  const sequence = await seedPurchase(wallet.context);

  await removeTestRecordKey(wallet.context.log, sequence);

  const outcome = await wallet.callTool('wallet.read', {});

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      purchases: [{ item: '[forgotten]', amount: '8.00 EUR', charged: '8.98 USD' }],
    },
  });
});

test('it pages the purchases newest first with next', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { purchase: 'first' });
  await seedPurchase(wallet.context, { purchase: 'second' });

  const first = await wallet.callTool('wallet.read', { limit: 1 });

  const next = first.status === 'ok' ? first.result['next'] : null;

  const second = await wallet.callTool('wallet.read', { limit: 1, before: next });

  expect([
    first.status === 'ok' ? first.result['purchases'] : null,
    second.status === 'ok' ? second.result['purchases'] : null,
  ]).toMatchObject([[{ purchase: 'second' }], [{ purchase: 'first' }]]);
});

test('it shows what a lift spent on a card and the rule that lifts for it', async () => {
  const definitions = await startTestDefinitions({
    projections: [...budgetProjections, walletBudgetsProjection, walletPurchasesProjection],
  });

  const limit = {
    id: 'card-a1',
    counts: 'spend',
    limitMicros: 65_000_000,
    period: 'month',
  } as const;

  featureBudgets.reservePrefix('card-');
  featureBudgets.add('wallet', { list: () => [limit], read: () => Promise.resolve([limit]) });

  onTestFinished(() => {
    featureBudgets.clear();
  });

  const context = {
    log: definitions.log,
    clock: definitions.clock,
    definitions: definitions.tasks.definitions,
  };

  const budgets = { ...context, zone: 'UTC', builtIn: () => [] };

  const card = {
    account: 'a1',
    kind: 'card',
    label: 'travel card',
    group: 'household',
    isLocked: false,
    isAssistantOwned: false,
    origins: [],
    username: null,
    placeID: null,
    state: 'ready',
    currency: 'AUD',
    frameOrigins: [],
    budget: 'card-a1',
  } satisfies ListedEntry;

  const tool = buildWalletReadTool({
    context,
    budgets,
    readEntries: () => Promise.resolve([card]),
  });

  await withWriteTransaction(definitions.writer, (tx) =>
    chargeBudgetsInTransaction(tx, budgets, {
      budgetIDs: ['card-a1'],
      amountMicros: 12_000_000,
      for: { kind: 'action', id: 'action-1' },
    }),
  );

  await mkdir(join(definitions.root, 'rules'), { recursive: true });

  await Bun.write(
    join(definitions.root, 'rules', 'cards.yaml'),
    'pay-fonts:\n  outcome: allow\n  tools: [shop.order]\n  destinations: [fonts.example.com]\n  lift: { perAction: 20, budget: card-a1 }\n',
  );

  await definitions.seed();

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'wallet.read', input: {} }),
    buildMockToolContext(),
  );

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      cards: [
        {
          card: 'a1',
          month: { liftBudget: '65.00 USD', liftSpent: '12.00 USD', left: '53.00 USD' },
        },
      ],
      lifts: [{ card: 'a1', merchants: ['fonts.example.com'], perAction: '20.00 USD' }],
    },
  });
});
