import { expect, test } from 'bun:test';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost({ workers: 'running' });

  const hourMs = 60 * 60_000;

  await ctx.addCard();
  await ctx.pass(0);

  ctx.asks.add('wallet.pay');
  ctx.checkouts.show({ viewID: 'vue_1' });

  return {
    ...ctx,
    hourMs,

    // The price of a payment of 8.00 EUR now, as the rules hear it.
    readPrice: async () => {
      ctx.ruled.splice(0);

      await ctx.pay();

      return ctx.ruled[0]?.price;
    },
  };
}

test('it asks the site once a day, for every currency at once', async () => {
  const ctx = await setupTest();

  // 10:00 to 23:00 of the first day
  await ctx.pass(13 * ctx.hourMs);

  const sameDay = ctx.site.asked;

  await ctx.pass(ctx.hourMs);

  expect({ sameDay, nextDay: ctx.site.asked }).toStrictEqual({ sameDay: 1, nextDay: 2 });
});

test('it asks again an hour later when the site fails, and keeps the last rates for 24 hours', async () => {
  const ctx = await setupTest();

  ctx.site.rates = null;

  await ctx.pass(14 * ctx.hourMs);
  await ctx.pass(ctx.hourMs);

  const failed = { asked: ctx.site.asked, price: await ctx.readPrice() };

  await ctx.pass(10 * ctx.hourMs);

  expect({ failed, later: await ctx.readPrice() }).toStrictEqual({
    failed: { asked: 3, price: 8.9816 },
    later: null,
  });
});

test('it goes by when nixie read the rates, also when a day brings the same ones', async () => {
  const ctx = await setupTest();

  await ctx.pass(14 * ctx.hourMs);
  await ctx.pass(23 * ctx.hourMs);

  const price = await ctx.readPrice();

  expect(price).toBe(8.9816);
});
