import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return ctx;
}

test('it records an unconfirmed purchase as paid and keeps its spending in the totals', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true } });

  const purchase = await ctx.pay();

  invariant(purchase.kind === 'done');

  const result = await ctx
    .assistant()
    .actByName('wallet.mark-paid', { purchaseID: purchase.value.purchaseID });

  const wallet = await ctx.readWallet();

  expect({
    kind: result.kind,
    status: wallet.purchases[0]?.status,
    spending: wallet.cards[0]?.spent,
    charges: ctx.countCharges(),
  }).toStrictEqual({ kind: 'done', status: 'paid', spending: '8.98 USD', charges: 1 });
});

test('it refuses a purchase that is already paid', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });

  const purchase = await ctx.pay();

  invariant(purchase.kind === 'done');

  const result = await ctx
    .assistant()
    .actByName('wallet.mark-paid', { purchaseID: purchase.value.purchaseID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-unconfirmed' } });
});

test('it refuses a purchase that was marked as never charged', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true } });

  const purchase = await ctx.pay();

  invariant(purchase.kind === 'done');

  const purchaseID = purchase.value.purchaseID;

  await ctx.you().actByName('wallet.mark-not-charged', { purchaseID });

  const result = await ctx.assistant().actByName('wallet.mark-paid', { purchaseID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-unconfirmed' } });
});

test('it refuses a purchase that does not exist', async () => {
  const ctx = await setupTest();
  const result = await ctx.assistant().actByName('wallet.mark-paid', { purchaseID: 'missing' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-purchase' } });
});
