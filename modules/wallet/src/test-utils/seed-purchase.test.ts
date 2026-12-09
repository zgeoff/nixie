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
    .select([
      'purchase',
      'charged_micros',
      'allowed_by_kind',
      'allowed_by_ref',
      'status',
      'repeats',
    ])
    .execute();

  expect(rows).toStrictEqual([
    {
      purchase: 'abc',
      charged_micros: 5_000_000,
      allowed_by_kind: 'rule',
      allowed_by_ref: 'allow-spending',
      status: 'paid',
      repeats: null,
    },
  ]);
});

test('it applies the overrides to what allowed the purchase and to the repeat', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, {
    allowedBy: { kind: 'approval', approval: 'approval-9' },
    repeats: 'yearly',
  });

  const rows = await wallet.context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select(['allowed_by_kind', 'allowed_by_ref', 'repeats'])
    .execute();

  expect(rows).toStrictEqual([
    { allowed_by_kind: 'approval', allowed_by_ref: 'approval-9', repeats: 'yearly' },
  ]);
});
