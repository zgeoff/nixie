import { expect, test } from 'bun:test';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { seedPurchase, startTestWallet } from '../test-utils';

test('it lists a purchase with its item, amounts and approval, and a repeating one as a subscription', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, {
    repeats: 'monthly',
    allowedBy: { kind: 'approval', approval: 'approval-1' },
  });

  const outcome = await wallet.callTool('wallet.read', {});

  const purchase = {
    purchase: 'pq3z8w1n5v',
    at: expect.stringMatching(/^2026-10-16T/u),
    merchant: 'fonts.example.com',
    amount: '8.00 EUR',
    charged: '8.98 USD',
    status: 'paid',
    allowedBy: 'approval',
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

test('it shows a purchase that nixie could not confirm with its status', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { status: 'unconfirmed' });

  const outcome = await wallet.callTool('wallet.read', {});

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { purchases: [{ status: 'unconfirmed', charged: '8.98 USD' }] },
  });
});

test('it shows no figure in dollars for a purchase with no exchange rate', async () => {
  const wallet = await startTestWallet();

  await seedPurchase(wallet.context, { chargedMicros: null });

  const outcome = await wallet.callTool('wallet.read', {});

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { purchases: [{ charged: null }] },
  });
});
