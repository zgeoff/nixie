import { expect, test } from 'bun:test';
import { seedPurchase, startTestWallet } from '../test-utils';

test('it marks a repeating purchase as cancelled and returns the time', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { repeats: 'monthly' });

  const outcome = await wallet.callTool('wallet.cancel', { purchase: 'pq3z8w1n5v' });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { purchase: 'pq3z8w1n5v', cancelledAt: expect.stringMatching(/^2026-10-16T/u) },
    record: { purchase: 'pq3z8w1n5v', cancelledAt: expect.stringMatching(/^2026-10-16T/u) },
  });
});

test('it refuses a purchase that no record holds with UNKNOWN_PURCHASE', async () => {
  const wallet = await startTestWallet();
  const outcome = await wallet.callTool('wallet.cancel', { purchase: 'zzzzzzzzzz' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'UNKNOWN_PURCHASE: no purchase has the ID zzzzzzzzzz',
  });
});

test('it refuses a purchase that does not repeat with NOT_REPEATING', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { repeats: null });

  const outcome = await wallet.callTool('wallet.cancel', { purchase: 'pq3z8w1n5v' });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'NOT_REPEATING: the purchase pq3z8w1n5v does not repeat',
  });
});

test('it stops listing a cancelled purchase among the repeating ones', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { repeats: 'yearly' });

  await wallet.callTool('wallet.cancel', { purchase: 'pq3z8w1n5v' });

  const outcome = await wallet.callTool('wallet.read', {});

  expect(outcome).toMatchObject({ status: 'ok', result: { subscriptions: [] } });
});
