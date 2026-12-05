import { expect, test } from 'bun:test';
import type { WalletTables } from '../types';
import { seedPurchase } from './seed-purchase';
import { startTestWallet } from './start-test-wallet';

test('it writes a purchase that the projection holds with the seeded amounts', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { purchase: 'abc', chargedMicros: 5_000_000 });

  const rows = await wallet.context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select(['purchase', 'charged_micros', 'approval', 'repeats'])
    .execute();

  expect(rows).toStrictEqual([
    { purchase: 'abc', charged_micros: 5_000_000, approval: 'lift', repeats: null },
  ]);
});

test('it applies the overrides to the approval and the repeat', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { approval: 'approval-9', repeats: 'yearly' });

  const rows = await wallet.context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select(['approval', 'repeats'])
    .execute();

  expect(rows).toStrictEqual([{ approval: 'approval-9', repeats: 'yearly' }]);
});
