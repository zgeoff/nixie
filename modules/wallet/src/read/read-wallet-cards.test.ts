import { expect, onTestFinished, test } from 'bun:test';
import { chargeBudgetsInTransaction, readBudgetStatuses } from '@heynixie/budgets';
import type { BudgetsContext } from '@heynixie/budgets';
import { withWriteTransaction } from '@heynixie/log/records';
import { featureBudgets } from '@heynixie/policy/budget';
import { startTestVault } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { createCardBudgets } from '../budget/create-card-budgets';
import { buildVaultCardHooks } from '../card/build-vault-card-hooks';
import { walletRecordTopics } from '../record/wallet-record-topics';
import { walletBudgetsProjection } from '../store/wallet-budgets-projection';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { seedPurchase } from '../test-utils';
import type { WalletTables } from '../types';
import { readWalletCards } from './read-wallet-cards';

async function setupTest() {
  const api = await startTestVault(undefined, {
    projections: [walletBudgetsProjection, walletPurchasesProjection],
    recordTopics: [walletRecordTopics],
  });

  const context = {
    log: api.context.log,
    clock: api.writer.clock,
    definitions: api.context.definitions,
  };

  const budgets = createCardBudgets(api.writer.db);

  featureBudgets.add('wallet', budgets.source);

  onTestFinished(() => {
    featureBudgets.clear();
  });

  api.vault.bindCards(buildVaultCardHooks(context, budgets.refresh));

  const budgetsContext: BudgetsContext = { ...context, zone: 'UTC', builtIn: () => [] };

  return {
    api,
    context,
    addCard: async () => {
      const added = await api.vault.addCard({
        label: 'travel card of the garden club',
        currency: 'AUD',
        secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
        frameOrigins: [],
        group: undefined,
        monthlyBudget: undefined,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'added', 'the card is added');

      return added.account;
    },
    charge: (budgetID: string, amountMicros: number) =>
      withWriteTransaction(api.writer, (tx) =>
        chargeBudgetsInTransaction(tx, budgetsContext, {
          budgetIDs: [budgetID],
          amountMicros,
          for: { kind: 'action', id: 'action-1' },
        }),
      ),
    readCards: async () =>
      readWalletCards({
        entries: await api.vault.readEntries(),
        statuses: await readBudgetStatuses(api.writer.db, budgetsContext),
        db: api.writer.db,
      }),
    readFingerprint: async (account: string) => {
      const row = await api.writer.db
        .$extendTables<WalletTables>()
        .selectFrom('vault_entries')
        .select('fingerprint')
        .where('account', '=', account)
        .executeTakeFirst();

      invariant(typeof row?.fingerprint === 'string', 'the card has a fingerprint');

      return row.fingerprint;
    },
  };
}

test('it shows what a lift spent and what the user approved on a card this month', async () => {
  const ctx = await setupTest();
  const account = await ctx.addCard();
  const card = await ctx.readFingerprint(account);

  await ctx.charge(`card-${account}`, 12_000_000);

  await seedPurchase(ctx.context, { purchase: 'approved-1', approval: 'owner', card });
  await seedPurchase(ctx.context, { purchase: 'lifted-1', approval: 'lift', card });
  await seedPurchase(ctx.context, { purchase: 'other-1', approval: 'owner' });

  const cards = await ctx.readCards();

  expect(cards.map((listed) => listed.month)).toStrictEqual([
    {
      liftBudget: '65.00 USD',
      liftSpent: '12.00 USD',
      left: '53.00 USD',
      approvedSpent: '8.98 USD',
    },
  ]);
});

test('it lists no card that the vault forgot', async () => {
  const ctx = await setupTest();
  const account = await ctx.addCard();

  await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true));

  const cards = await ctx.readCards();

  expect(cards).toStrictEqual([]);
});
