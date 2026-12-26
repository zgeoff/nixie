import { expect, test } from 'bun:test';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  ctx.checkouts.show({ viewID: 'vue_1' });
  ctx.checkouts.show({ viewID: 'vue_2', landing: { hasCardField: true } });

  return ctx;
}

test('it types nothing for a call that a rule allowed when an equal payment turned unconfirmed after it was asked for', async () => {
  const ctx = await setupTest();
  const [first, second] = await Promise.all([ctx.pay({ viewID: 'vue_2' }), ctx.pay()]);

  expect({ first, second, charges: ctx.countCharges() }).toMatchObject({
    first: { kind: 'done', value: { status: 'unconfirmed' } },
    second: { kind: 'refused', refusal: { kind: 'unconfirmed-repeat' } },
    charges: 1,
  });
});

test('it pays a call that you approved with the earlier unconfirmed purchase on its card', async () => {
  const ctx = await setupTest();

  await ctx.pay({ viewID: 'vue_2' });
  await ctx.pay();
  await ctx.approve();

  expect(ctx.countCharges()).toBe(2);
});

test('it types nothing for a call that you approved when it was asked for before the equal payment turned unconfirmed', async () => {
  const ctx = await setupTest();

  ctx.asks.add('wallet.pay');

  const asked = await ctx.pay();

  ctx.asks.clear();

  await ctx.pay({ viewID: 'vue_2' });
  await ctx.approve();

  const result = 'actionID' in asked ? await ctx.readResult(asked.actionID) : asked.kind;

  expect({ result, charges: ctx.countCharges() }).toMatchObject({
    result: { result: { kind: 'refused', refusal: { kind: 'unconfirmed-repeat' } } },
    charges: 1,
  });
});
