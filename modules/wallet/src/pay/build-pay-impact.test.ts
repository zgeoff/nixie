import { expect, test } from 'bun:test';
import { buildCardField } from '../test-utils/create-fake-checkouts.ts';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return {
    ...ctx,

    // Leaves an unconfirmed payment of 8.00 EUR at the shop behind, and opens the checkout again.
    payUnconfirmed: async (input: Parameters<typeof ctx.pay>[0] = {}) => {
      const result = await ctx.pay(input);

      ctx.ruled.splice(0);

      return result.kind === 'done' ? result.value.purchaseID : result.kind;
    },
  };
}

test('it leaves a purchase to the rules at its price in dollars', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.pay();

  expect(ctx.ruled[0]).toStrictEqual({ effects: ['wallet.pay'], price: 8.9816 });
});

test('it leaves a purchase that repeats to the rules, as it does a one-off purchase', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay({ repeats: 'yearly' });

  expect({ kind: result.kind, ruled: ctx.ruled[0] }).toStrictEqual({
    kind: 'done',
    ruled: { effects: ['wallet.pay'], price: 8.9816 },
  });
});

test('it charges a page in dollars what it says, with no margin', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', total: { amount: '8.00', currency: 'USD' } });

  await ctx.pay({ amount: { value: '8.00', currency: 'USD' } });

  expect(ctx.ruled[0]).toStrictEqual({ effects: ['wallet.pay'], price: 8 });
});

test('it asks with no price when the rates hold none for the page’s currency', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', total: { amount: '8.00', currency: 'CHF' } });

  const result = await ctx.pay({ amount: { value: '8.00', currency: 'CHF' } });

  expect({ kind: result.kind, ruled: ctx.ruled[0] }).toStrictEqual({
    kind: 'asked',
    ruled: { effects: ['wallet.pay', 'wallet.unclear-total'], price: null },
  });
});

test('it asks when nixie has read no rate for 24 hours', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });
  ctx.clock.advance(24 * 60 * 60_000 + 1);

  const result = await ctx.pay();

  expect({ kind: result.kind, ruled: ctx.ruled[0] }).toStrictEqual({
    kind: 'asked',
    ruled: { effects: ['wallet.pay', 'wallet.unclear-total'], price: null },
  });
});

test.each([
  {
    title: 'on a page with no total',
    total: null,
    currency: 'EUR',
    kind: 'asked',
    effects: ['wallet.pay', 'wallet.unclear-total'],
  },
  {
    title: 'that calls bare dollars Canadian',
    total: { amount: '8.00', currency: null },
    currency: 'CAD',
    kind: 'done',
    effects: ['wallet.pay'],
  },
  {
    title: 'that calls bare dollars US ones',
    total: { amount: '8.00', currency: null },
    currency: 'USD',
    kind: 'done',
    effects: ['wallet.pay'],
  },
])('it ends as $kind for a payment $title', async (row) => {
  const ctx = await setupTest();

  ctx.site.rates = { dollars: { CAD: '0.7', EUR: '1.09' }, date: '2026-12-05' };

  ctx.clock.advance(24 * 60 * 60_000);

  await ctx.readRates();

  ctx.checkouts.show({ viewID: 'vue_1', total: row.total });

  const result = await ctx.pay({ amount: { value: '8.00', currency: row.currency } });

  expect({ kind: result.kind, effects: ctx.ruled[0]?.effects }).toStrictEqual({
    kind: row.kind,
    effects: row.effects,
  });
});

test('it asks before a locked card is opened', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard('work card', { isLocked: true });

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay({ entryID });

  expect({ kind: result.kind, effects: ctx.ruled[0]?.effects }).toStrictEqual({
    kind: 'asked',
    effects: ['wallet.pay', 'wallet.open-locked'],
  });
});

test('it asks about a purchase that repeats an unconfirmed one, and names that one on the card', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true } });

  await ctx.payUnconfirmed();

  const result = await ctx.pay();
  const [question] = await ctx.readQuestions();

  expect({ kind: result.kind, effects: ctx.ruled[0]?.effects, question }).toMatchObject({
    kind: 'asked',
    effects: ['wallet.pay', 'wallet.repeat-unconfirmed'],
    question: {
      description: {
        value: {
          fields: expect.toIncludeAllPartialMembers([
            {
              label: 'Equal payment',
              value: expect.stringMatching(
                /^pur_\w+ of 2026-12-04 10:00 UTC is still unconfirmed/u,
              ),
            },
          ]),
        },
      },
    },
  });
});

test('it takes two dollars for the same currency when it looks for an unconfirmed one', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    total: { amount: '8.00', currency: 'USD' },
    landing: { hasCardField: true },
  });

  await ctx.payUnconfirmed({ amount: { value: '8.00', currency: 'USD' } });

  ctx.checkouts.show({ viewID: 'vue_1', total: { amount: '8.00', currency: null } });

  await ctx.pay({ amount: { value: '8.00', currency: 'CAD' } });

  expect(ctx.ruled[0]?.effects).toContain('wallet.repeat-unconfirmed');
});

test('it leaves a purchase to the rules once you mark the unconfirmed one as never charged', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true } });

  const purchaseID = await ctx.payUnconfirmed();

  await ctx.you().actByName('wallet.mark-not-charged', { purchaseID });
  await ctx.pay();

  expect(ctx.ruled[0]?.effects).toStrictEqual(['wallet.pay']);
});

test('it leaves a purchase to the rules once you mark the unconfirmed one as paid', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true } });

  const purchaseID = await ctx.payUnconfirmed();

  await ctx.assistant().actByName('wallet.mark-paid', { purchaseID });
  await ctx.pay();

  expect(ctx.ruled[0]?.effects).toStrictEqual(['wallet.pay']);
});

test.each([
  {
    shop: 'moss.example',
    kind: 'done',
    effects: ['wallet.pay'],
    shops: ['moss.example', 'reef.example'],
    fields: undefined,
  },
  {
    shop: 'reef.example',
    kind: 'asked',
    effects: ['wallet.pay', 'wallet.repeat-unconfirmed'],
    shops: ['reef.example'],
    fields: [
      { label: 'Shop', value: 'reef.example' },
      { label: 'Checkout site', value: 'checkout.example' },
    ],
  },
])('it ends as $kind for $shop after an unclear purchase at the same processor', async (row) => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    origin: 'https://checkout.example',
    landing: { origin: 'https://reef.example' },
  });

  await ctx.payUnconfirmed({ shop: 'https://WWW.reef.example/orders' });

  const result = await ctx.pay({ shop: row.shop });
  const wallet = await ctx.readWallet();
  const [question] = await ctx.readQuestions();

  expect({
    kind: result.kind,
    effects: ctx.ruled[0]?.effects,
    shops: wallet.purchases.map((purchase) => purchase.shop),
    destinations: ctx.places[0],
    fields:
      question?.description.kind === 'drawn'
        ? question.description.value.fields.filter((field) =>
            ['Shop', 'Checkout site'].includes(field.label),
          )
        : undefined,
  }).toStrictEqual({
    kind: row.kind,
    effects: row.effects,
    shops: [...row.shops],
    destinations: [{ kind: 'host', id: 'checkout.example' }],
    fields: row.fields === undefined ? undefined : [...row.fields],
  });
});

test.each([
  { title: 'from another shop', page: { origin: 'https://fonts.example' }, value: '8.00' },
  { title: 'for another amount', page: {}, value: '9.00' },
])('it leaves a purchase to the rules when the unconfirmed one was $title', async (row) => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    total: { amount: row.value, currency: 'EUR' },
    landing: { hasCardField: true },
    ...row.page,
  });

  await ctx.payUnconfirmed({ amount: { value: row.value, currency: 'EUR' } });

  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.pay();

  expect(ctx.ruled[0]?.effects).toStrictEqual(['wallet.pay']);
});

test('it names the shop and each payment frame as the places that a payment reaches', async () => {
  const ctx = await setupTest();

  const frame = 'https://pay.example';

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: 'card-number', origin: frame, depth: 1 }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      buildCardField({ control: 'E3', role: 'card-code' }),
    ],
  });

  await ctx.pay();

  expect(ctx.places).toStrictEqual([
    [
      { kind: 'host', id: 'shop.example' },
      { kind: 'payment-frame', id: frame },
    ],
  ]);
});

test('it includes the named fields and their form destination on the payment card', async () => {
  const ctx = await setupTest();

  ctx.asks.add('wallet.pay');

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: null, postsTo: 'https://process.example' }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      buildCardField({ control: 'E3', role: 'card-code' }),
    ],
  });

  await ctx.pay({ card: { number: 'E1' } });

  const [question] = await ctx.readQuestions();

  expect(question?.description).toMatchObject({
    value: {
      fields: expect.toIncludeAllPartialMembers([
        { label: 'Payment destination', value: 'https://process.example' },
        { label: 'Card number field', value: 'E1' },
        { label: 'Expiry field', value: 'E2' },
        { label: 'Security code field', value: 'E3' },
      ]),
    },
  });
});

test('it shows the Pay button’s destination in the approval and opens the card for that destination', async () => {
  const ctx = await setupTest();

  const receiver = 'https://receiver.example';

  ctx.asks.add('wallet.pay');
  ctx.checkouts.show({ viewID: 'vue_1', submitPostsTo: receiver });

  await ctx.pay();

  const [question] = await ctx.readQuestions();

  await ctx.approve();

  expect({
    question: question?.description,
    destinations: ctx.places[0],
    charges: ctx.countCharges(),
    frames: ctx.checkouts.landingAsks,
  }).toMatchObject({
    question: { value: { fields: expect.toIncludeAllPartialMembers([{ value: receiver }]) } },
    destinations: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'payment-frame', id: receiver },
    ],
    charges: 1,
    frames: [[]],
  });
});
