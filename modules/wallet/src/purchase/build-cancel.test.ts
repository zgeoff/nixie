import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  ctx.checkouts.show({ viewID: 'vue_1' });

  return {
    ...ctx,
    buy: async (input: Parameters<typeof ctx.pay>[0] = {}) => {
      const paid = await ctx.pay(input);

      invariant(paid.kind === 'done', () => `the payment ended ${JSON.stringify(paid)}`);

      return paid.value.purchaseID;
    },
    cancel: (purchaseID: string) => ctx.assistant().actByName('wallet.cancel', { purchaseID }),
  };
}

test('it marks a repeating purchase as cancelled, and stops listing it', async () => {
  const ctx = await setupTest();
  const purchaseID = await ctx.buy({ repeats: 'monthly' });
  const result = await ctx.cancel(purchaseID);
  const wallet = await ctx.readWallet();

  expect({ result, repeating: wallet.repeating, purchases: wallet.purchases }).toMatchObject({
    result: { kind: 'done', value: { cancelledAtMs: ctx.clock.now() } },
    repeating: [],
    purchases: [{ purchaseID, status: 'paid' }],
  });
});

test('it keeps the first time when a purchase is cancelled twice', async () => {
  const ctx = await setupTest();
  const purchaseID = await ctx.buy({ repeats: 'yearly' });

  const firstMs = ctx.clock.now();

  await ctx.cancel(purchaseID);

  ctx.clock.advance(60_000);

  const again = await ctx.cancel(purchaseID);

  expect(again).toMatchObject({ kind: 'done', value: { cancelledAtMs: firstMs } });
});

test('it refuses a purchase that does not repeat', async () => {
  const ctx = await setupTest();
  const purchaseID = await ctx.buy();
  const result = await ctx.cancel(purchaseID);

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-repeating' } });
});

test('it refuses an ID that names no purchase', async () => {
  const ctx = await setupTest();
  const result = await ctx.cancel('pur_none');

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-purchase' } });
});
