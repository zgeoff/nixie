import { expect, test } from 'bun:test';
import { writePurchaseNotCharged } from '../store/write-purchase-not-charged';
import { seedPurchase } from '../test-utils/seed-purchase';
import { startTestPay } from '../test-utils/start-test-pay';

async function setupTest(pageTotal: string | null = '8.00 EUR') {
  const ctx = await startTestPay({
    pageTotal,
    rates: { 'EUR:USD': { rate: 1.09, date: '2026-12-04' } },
  });

  const account = await ctx.addCard({ label: 'garden club card' });

  const input = {
    tab: ctx.guest.tab,
    amount: { value: '8.00', currency: 'EUR' },
    item: 'one font licence',
    submit: 'E12',
  };

  return { ...ctx, account, input };
}

test('it prepares a purchase whose page total matches, with its charge in dollars', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 EUR',
      charged: '8.98 USD',
    },
  });
});

test('it refuses with TOTAL_MISMATCH, and the page total, when the page shows another total than declared', async () => {
  const ctx = await setupTest('9.00 EUR');
  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toMatchObject({
    refusalCode: 'TOTAL_MISMATCH',
    result: { refused: { pageTotal: '9.00 EUR' } },
  });
});

test('it refuses with TOTAL_MISMATCH when the page prices in another currency than declared', async () => {
  const ctx = await setupTest('8.00 USD');
  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toMatchObject({
    refusalCode: 'TOTAL_MISMATCH',
    result: { refused: { pageTotal: '8.00 USD' } },
  });
});

test('it asks whatever a rule says when the page shows no total, and binds none', async () => {
  const ctx = await setupTest(null);
  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: null,
      charged: '8.98 USD',
    },
    alwaysAsk: true,
  });
});

test('it asks whatever a rule says when a page in bare dollars is declared in another dollar', async () => {
  const ctx = await setupTest('8.00 $');

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '8.00', currency: 'CAD' },
  });

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 $',
      charged: null,
    },
    alwaysAsk: true,
  });
});

test('it leaves a page in bare dollars to the rules when its amount matches the declared one', async () => {
  const ctx = await setupTest('8.00 $');

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '8.00', currency: 'USD' },
  });

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 $',
      charged: '8.00 USD',
    },
  });
});

test('it leaves a purchase that repeats to the rules, as it does a one-off purchase', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay({ ...ctx.input, repeats: 'monthly' });

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 EUR',
      charged: '8.98 USD',
    },
  });
});

test('it asks whatever a rule says when an earlier purchase of the same amount from the merchant is unconfirmed', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 EUR',
      charged: '8.98 USD',
    },
    alwaysAsk: true,
  });
});

test('it leaves a purchase to the rules once the earlier unconfirmed one is marked as never charged', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, {
    purchase: 'k4m9t2x7qa',
    status: 'unconfirmed',
    merchant: 'shop.example.org',
  });

  await writePurchaseNotCharged(ctx.context, 'k4m9t2x7qa');

  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 EUR',
      charged: '8.98 USD',
    },
  });
});

test('it leaves a purchase to the rules when the unconfirmed one is from another merchant', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'fonts.example.com' });

  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 8.9816,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '8.00 EUR',
      charged: '8.98 USD',
    },
  });
});

test('it leaves a purchase to the rules when the unconfirmed one from the merchant was for another amount', async () => {
  const ctx = await setupTest('9.00 EUR');

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '9.00', currency: 'EUR' },
  });

  expect(prepared).toStrictEqual({
    destinations: ['shop.example.org'],
    entryGroup: expect.any(String),
    amount: 10.1043,
    expectURL: 'https://shop.example.org/checkout',
    expectWindow: {
      account: ctx.account,
      origin: 'https://shop.example.org',
      entryVersion: expect.any(Number),
      total: '9.00 EUR',
      charged: '10.10 USD',
    },
  });
});

test('it goes ahead with no amount when the source has no rate for the page’s currency', async () => {
  const ctx = await setupTest(null);

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '8.00', currency: 'CHF' },
  });

  expect(prepared).toMatchObject({
    expectWindow: { charged: null },
  });

  expect(prepared).not.toHaveProperty('amount');
});

test('it charges a page in dollars what it says, with no margin', async () => {
  const ctx = await setupTest('8.00 USD');

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '8.00', currency: 'USD' },
  });

  expect(prepared).toMatchObject({ amount: 8 });
});

test('it refuses with WHICH_CARD when the vault holds several cards and the call names none', async () => {
  const ctx = await setupTest();

  await ctx.addCard({ label: 'work card' });

  const prepared = await ctx.preparePay(ctx.input);

  expect(prepared).toMatchObject({ refusalCode: 'WHICH_CARD' });
});

test('it takes the card that the call names when the vault holds several', async () => {
  const ctx = await setupTest();

  await ctx.addCard({ label: 'work card' });

  const prepared = await ctx.preparePay({ ...ctx.input, card: ctx.account });

  expect(prepared).toMatchObject({ expectWindow: { account: ctx.account } });
});

test('it refuses with UNKNOWN_CARD for a card that the vault does not hold', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay({ ...ctx.input, card: 'nosuchcard' });

  expect(prepared).toMatchObject({ refusalCode: 'UNKNOWN_CARD' });
});

test('it refuses with BAD_AMOUNT for an amount of no value', async () => {
  const ctx = await setupTest();

  const prepared = await ctx.preparePay({
    ...ctx.input,
    amount: { value: '0', currency: 'EUR' },
  });

  expect(prepared).toMatchObject({ refusalCode: 'BAD_AMOUNT' });
});
