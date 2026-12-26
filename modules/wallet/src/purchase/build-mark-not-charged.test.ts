import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return {
    ...ctx,
    buy: async (hasCardField: boolean) => {
      ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField } });

      const paid = await ctx.pay();

      invariant(paid.kind === 'done', () => `the payment ended ${JSON.stringify(paid)}`);

      return paid.value.purchaseID;
    },
    mark: (purchaseID: string) => ctx.you().actByName('wallet.mark-not-charged', { purchaseID }),
  };
}

test('it takes an unconfirmed purchase out of the totals', async () => {
  const ctx = await setupTest();
  const purchaseID = await ctx.buy(true);
  const before = await ctx.readWallet();

  await ctx.mark(purchaseID);

  const after = await ctx.readWallet();

  expect({ before, after }).toMatchObject({
    before: { cards: [{ spent: '8.98 USD' }], purchases: [{ status: 'unconfirmed' }] },
    after: { cards: [{ spent: '0.00 USD' }], purchases: [{ status: 'not-charged' }] },
  });
});

test('it refuses a paid purchase', async () => {
  const ctx = await setupTest();
  const purchaseID = await ctx.buy(false);
  const result = await ctx.mark(purchaseID);

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-unconfirmed' } });
});
