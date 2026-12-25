import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return {
    ...ctx,

    // Pays that many dollars at the shop.
    buy: async (
      value: string,
      input: Parameters<typeof ctx.pay>[0] = {},
      shop = 'shop.example',
    ) => {
      ctx.checkouts.show({
        viewID: 'vue_1',
        origin: `https://${shop}`,
        total: { amount: value, currency: 'USD' },
      });

      const paid = await ctx.pay({ amount: { value, currency: 'USD' }, item: value, ...input });

      invariant(paid.kind === 'done', () => `the payment ended ${JSON.stringify(paid)}`);

      return paid.value.purchaseID;
    },
  };
}

test('it lists the cards with what each spent this month, and the purchases with the newest first', async () => {
  const ctx = await setupTest();
  const first = await ctx.buy('8.00');
  const second = await ctx.buy('2.50', { repeats: 'monthly', item: 'a newsletter' });
  const read = await ctx.assistant().act('wallet.read', {});

  invariant(read.kind === 'done', 'the read ended');

  expect(read.value).toStrictEqual({
    month: '2026-12',
    cards: [
      {
        entryID: 'card-1',
        label: 'garden club card',
        groupID: 'group-1',
        isLocked: false,
        spent: '10.50 USD',
      },
    ],
    purchases: [
      {
        purchaseID: second,
        atMs: ctx.clock.now(),
        shop: 'shop.example',
        amount: '2.50 USD',
        charged: '2.50 USD',
        status: 'paid',
        item: 'a newsletter',
        allowedBy: 'rule',
        repeats: 'monthly',
      },
      {
        purchaseID: first,
        atMs: ctx.clock.now(),
        shop: 'shop.example',
        amount: '8.00 USD',
        charged: '8.00 USD',
        status: 'paid',
        item: '8.00',
        allowedBy: 'rule',
        repeats: null,
      },
    ],
    repeating: [
      {
        purchaseID: second,
        shop: 'shop.example',
        item: 'a newsletter',
        repeats: 'monthly',
        charged: '2.50 USD',
      },
    ],
    next: null,
  });
});

test('it shows no figure in dollars for a purchase with no exchange rate, and counts it apart', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', total: { amount: '8.00', currency: 'CHF' } });

  await ctx.pay({ amount: { value: '8.00', currency: 'CHF' } });
  await ctx.approve();

  const wallet = await ctx.readWallet();

  expect(wallet).toMatchObject({
    cards: [{ spent: '0.00 USD' }],
    purchases: [{ amount: '8.00 CHF', charged: null }],
    page: { unpriced: 1 },
  });
});

test('it reads older purchases from the next of the page before', async () => {
  const ctx = await setupTest();
  const oldest = await ctx.buy('1.00');
  const middle = await ctx.buy('2.00');
  const newest = await ctx.buy('3.00');
  const page = await ctx.readWallet({ limit: 2 });
  const rest = await ctx.readWallet({ limit: 2, before: middle });

  const pages = [page, rest].map((one) => ({
    ids: one.purchases.map((purchase) => purchase.purchaseID),
    next: one.next,
  }));

  expect(pages).toStrictEqual([
    { ids: [newest, middle], next: middle },
    { ids: [oldest], next: null },
  ]);
});

test('it adds up an earlier month for you, with each shop and the cards that you forgot', async () => {
  const ctx = await setupTest();

  await ctx.buy('8.00');
  await ctx.buy('3.00', {}, 'moss.example');

  ctx.held.delete('card-1');

  await ctx.addCard('work card');

  ctx.clock.advance(31 * 24 * 60 * 60_000);

  const december = await ctx.readWallet({ month: '2026-12' });
  const january = await ctx.readWallet();

  expect({ december: december.page, january }).toMatchObject({
    december: {
      shops: [
        { shop: 'shop.example', spent: '8.00 USD', purchases: 1 },
        { shop: 'moss.example', spent: '3.00 USD', purchases: 1 },
      ],
      forgottenCards: '11.00 USD',
      unpriced: 0,
    },
    january: { month: '2027-01', page: { shops: [], forgottenCards: '0.00 USD' } },
  });
});

test('it takes no month from the assistant', async () => {
  const ctx = await setupTest();
  const read = await ctx.assistant().act('wallet.read', { month: '2026-11' });

  expect(read).toMatchObject({ kind: 'invalid', issues: [{ path: ['month'] }] });
});
