import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createShopTill } from './create-shop-till.ts';

function setupTest() {
  const till = createShopTill();

  const readText = async (address: string): Promise<string> => {
    const answered = await till.answer(new Request(address));

    return answered?.text() ?? '';
  };

  return {
    till,
    readText,
    pay: (way: string) =>
      till.answer(
        new Request('https://tide-shop.example/pay', {
          method: 'POST',
          body: new URLSearchParams({ way, number: '4000 0000 0000 0002' }),
        }),
      ),
  };
}

test('it asks for the currency that the address names, and for euros otherwise', async () => {
  const ctx = setupTest();

  const plain = await ctx.readText('https://tide-shop.example/checkout');
  const named = await ctx.readText('https://tide-shop.example/checkout?currency=GBP');

  expect([plain, named]).toStrictEqual([
    expect.stringContaining('Total: 8.00 EUR'),
    expect.stringContaining('Total: 8.00 GBP'),
  ]);
});

test('it leads to a receipt that repeats the card', async () => {
  const ctx = setupTest();

  const answered = await ctx.pay('plain');
  const receipt = await ctx.readText('https://tide-shop.example/receipt');

  expect([answered?.headers.get('location'), receipt]).toStrictEqual([
    '/receipt',
    expect.stringContaining('You paid with 4000 0000 0000 0002'),
  ]);
});

test('it shows a bare dollar total and takes the payment when the expiry lists submit both parts', async () => {
  const ctx = setupTest();

  const checkout = await ctx.readText('https://tide-shop.example/checkout?way=split-expiry');

  const answered = await ctx.till.answer(
    new Request('https://tide-shop.example/pay', {
      method: 'POST',
      body: new URLSearchParams({
        way: 'split-expiry',
        number: '4000 0000 0000 0002',
        month: '04',
        year: '2031',
      }),
    }),
  );

  expect([checkout, answered?.headers.get('location')]).toStrictEqual([
    expect.toIncludeMultiple(['Total: $8.00', 'select name="month"', 'select name="year"']),
    '/receipt',
  ]);

  expect(checkout).not.toInclude('autocomplete=');
});

test("it shows the bank's check in a frame of the bank's own site", async () => {
  const ctx = setupTest();

  const answered = await ctx.pay('bank');
  const page = await answered?.text();
  const check = await ctx.readText('https://tide-bank.example/check');

  expect([page, check]).toStrictEqual([
    expect.stringContaining('src="https://tide-bank.example/check"'),
    expect.stringContaining('Your bank checks this payment'),
  ]);
});

test('it counts a payment that it never answers', async () => {
  const ctx = setupTest();

  void ctx.pay('silent');

  await waitFor(async () => {
    const till = await ctx.readText('https://tide-shop.example/charges');

    expect(till).toInclude('The shop was paid this many times: 1');
  });
});

test('it takes no money from a card that it declines, and asks for a card again', async () => {
  const ctx = setupTest();

  const answered = await ctx.pay('declined');
  const page = await answered?.text();
  const till = await ctx.readText('https://tide-shop.example/charges');

  expect([page, till]).toStrictEqual([
    expect.toIncludeMultiple(['Your card was declined.', 'autocomplete="cc-number"']),
    expect.stringContaining('The shop was paid this many times: 0'),
  ]);
});

test.each([
  { way: 'plain', total: 'Total: 8.00 EUR' },
  { way: 'no-total', total: 'You pay what the harbour office told you.' },
  { way: 'changing', total: 'Total: 9.00 EUR' },
])('it shows the total of the $way checkout', async (row) => {
  const ctx = setupTest();

  const page = await ctx.readText(`https://tide-shop.example/checkout?way=${row.way}`);

  expect(page).toInclude(row.total);
});

test('it leaves every other page to the shop', async () => {
  const ctx = setupTest();

  const answered = await ctx.till.answer(new Request('https://tide-shop.example/about'));

  expect(answered).toBeNull();
});
