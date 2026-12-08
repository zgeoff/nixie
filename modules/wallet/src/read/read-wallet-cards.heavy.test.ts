import { expect, test } from 'bun:test';
import { startTestVault } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';
import { walletRecordTopics } from '../record/wallet-record-topics';
import { walletPurchasesProjection } from '../store/wallet-purchases-projection';
import { writePurchaseNotCharged } from '../store/write-purchase-not-charged';
import { seedPurchase } from '../test-utils';
import type { WalletTables } from '../types';
import { readSpending } from './read-spending';
import { readWalletCards } from './read-wallet-cards';

async function setupTest() {
  const api = await startTestVault(undefined, {
    projections: [walletPurchasesProjection],
    recordTopics: [walletRecordTopics],
  });

  const context = {
    log: api.context.log,
    clock: api.writer.clock,
    definitions: api.context.definitions,
  };

  api.vault.bindCards(true);

  const month = new Date(api.writer.clock.now()).toISOString().slice(0, 7);

  return {
    api,
    context,
    month,
    addCard: async () => {
      const added = await api.vault.addCard({
        label: 'travel card of the garden club',
        secret: { number: '4929111122223333', expiry: '12/31', code: '58173' },
        group: undefined,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'added', 'the card is added');

      return added.account;
    },
    readCards: async () =>
      readWalletCards({
        entries: await api.vault.readEntries(),
        db: api.writer.db,
        month,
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

test('it shows what nixie spent with a card this month, an unconfirmed purchase included', async () => {
  const ctx = await setupTest();
  const account = await ctx.addCard();
  const card = await ctx.readFingerprint(account);

  await seedPurchase(ctx.context, { purchase: 'paid-1', card });
  await seedPurchase(ctx.context, { purchase: 'unconfirmed-1', status: 'unconfirmed', card });
  await seedPurchase(ctx.context, { purchase: 'other-1' });

  const cards = await ctx.readCards();

  expect(cards.map((listed) => listed.spent)).toStrictEqual(['17.96']);
});

test('it leaves out a purchase that the user marked as never charged', async () => {
  const ctx = await setupTest();
  const account = await ctx.addCard();
  const card = await ctx.readFingerprint(account);

  await seedPurchase(ctx.context, { purchase: 'unconfirmed-1', status: 'unconfirmed', card });
  await writePurchaseNotCharged(ctx.context, 'unconfirmed-1');

  const cards = await ctx.readCards();

  expect(cards.map((listed) => listed.spent)).toStrictEqual(['0.00']);
});

test('it totals the purchases of cards the vault forgot in one row, with no card ID', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { purchase: 'gone-1', card: 'fingerprint-of-a-forgotten-card' });

  const spending = await readSpending(ctx.api.writer.db, ctx.month, []);

  expect(spending.cards).toStrictEqual([
    { shortID: null, label: 'Forgotten cards', spent: '8.98' },
  ]);
});

test('it lists each merchant, highest first, and counts a purchase with no charge only as unpriced', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { purchase: 'a-1', chargedMicros: 5_000_000 });
  await seedPurchase(ctx.context, { purchase: 'a-2', chargedMicros: 7_000_000 });
  await seedPurchase(ctx.context, { purchase: 'a-3', chargedMicros: null });

  const spending = await readSpending(ctx.api.writer.db, ctx.month, []);

  expect([spending.merchants, spending.unpriced]).toStrictEqual([
    [{ merchant: 'fonts.example.com', spent: '12.00', purchases: 2 }],
    1,
  ]);
});

test('it totals no purchase of another month', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { purchase: 'a-1' });

  const spending = await readSpending(ctx.api.writer.db, '2020-01', []);

  expect(spending.merchants).toStrictEqual([]);
});

test('it lists no card that the vault forgot', async () => {
  const ctx = await setupTest();
  const account = await ctx.addCard();

  await ctx.api.vault.forgetEntry(account, () => Promise.resolve(true));

  const cards = await ctx.readCards();

  expect(cards).toStrictEqual([]);
});
