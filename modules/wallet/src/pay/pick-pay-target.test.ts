import { expect, test } from 'bun:test';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.readRates();

  return ctx;
}

test.each([
  { value: '0', currency: 'EUR' },
  { value: '8.0001', currency: 'EUR' },
  { value: '8.00', currency: 'eur' },
  { value: 'eight', currency: 'EUR' },
])('it refuses with bad-amount for $value $currency', async (amount) => {
  const ctx = await setupTest();

  await ctx.addCard();

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay({ amount });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'bad-amount' } });
});

test('it refuses with which-card, and lists them, when the vault holds several cards and the call names none', async () => {
  const ctx = await setupTest();

  await ctx.addCard();
  await ctx.addCard('work card');

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay();

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'which-card',
      message: expect.stringContaining('“garden club card”, “work card”'),
    },
  });
});

test('it takes the card that the call names when the vault holds several', async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  const entryID = await ctx.addCard('work card');

  ctx.asks.add('wallet.pay');
  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.pay({ entryID });

  const [question] = await ctx.readQuestions();

  expect(question?.description).toMatchObject({
    value: { fields: expect.toIncludeAllPartialMembers([{ label: 'Card', value: 'work card' }]) },
  });
});

test.each([
  {
    title: 'a card that the vault does not hold',
    card: { entryID: 'card-9' },
    says: 'No card has that ID',
  },
  { title: 'an empty vault', card: {}, says: 'holds no card' },
])('it refuses with which-card for $title', async (row) => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay(row.card);

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'which-card', message: expect.stringContaining(row.says) },
  });
});

test('it refuses with total-mismatch when the page shows another amount, and gives the one on the page', async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  ctx.checkouts.show({ viewID: 'vue_1', total: { amount: '9.00', currency: 'EUR' } });

  const result = await ctx.pay();

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'total-mismatch', message: expect.stringContaining('9.00 EUR, not 8.00 EUR') },
  });
});

test('it refuses with page-changed for a view that nixie no longer has', async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  const result = await ctx.pay();

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});

test('it refuses with page-changed for a control that the view doesn’t name', async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  ctx.checkouts.show({ viewID: 'vue_1' });

  const result = await ctx.pay({ submit: 'E99' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'page-changed' } });
});

test('it refuses with no-card-field for a page that takes no card', async () => {
  const ctx = await setupTest();

  await ctx.addCard();

  ctx.checkouts.show({ viewID: 'vue_1', fields: [] });

  const result = await ctx.pay();

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'no-card-field' } });
});
