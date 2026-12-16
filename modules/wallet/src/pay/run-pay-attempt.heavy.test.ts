import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { seedPurchase } from '../test-utils/seed-purchase';
import { startTestPay } from '../test-utils/start-test-pay';

async function setupTest() {
  const ctx = await startTestPay({
    pageTotal: '8.00 EUR',
    rates: { 'EUR:USD': { rate: 1.09, date: '2026-12-04' } },
  });

  await ctx.addCard({ label: 'garden club card' });

  const input = {
    tab: ctx.guest.tab,
    amount: { value: '8.00', currency: 'EUR' },
    item: 'one font licence',
    submit: 'E12',
  };

  return { ...ctx, input };
}

test('it fills nothing for a rule-allowed call when an earlier purchase of the same amount turned unconfirmed after it was queued', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const attempt = await ctx.queuePay(ctx.input, prepared);

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const response = await ctx.runAttempt(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason:
      'UNCONFIRMED_REPEAT: an earlier payment of the same amount to this site is unconfirmed, and nobody approved this one after it, so nothing was filled. Call again to ask for approval',
  });
});

test('it fills nothing for a queued call when an identical later call was prepared as a repeat', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const attempt = await ctx.queuePay(ctx.input, prepared);

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  await ctx.preparePay(ctx.input);

  const response = await ctx.runAttempt(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason:
      'UNCONFIRMED_REPEAT: an earlier payment of the same amount to this site is unconfirmed, and nobody approved this one after it, so nothing was filled. Call again to ask for approval',
  });
});

test('it fills a call that the user approved after it was prepared beside the earlier unconfirmed purchase', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const attempt = await ctx.queueApprovedPay(ctx.input, prepared);

  // the stand-in browser refuses every fill, so a refusal from it shows the repeat check let it by
  const response = await ctx.runAttempt(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason: 'FAILED: the browser failed while it filled the form. The report says what it saw',
  });
});

test('it fills nothing for an approved call prepared before the earlier purchase turned unconfirmed', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const attempt = await ctx.queueApprovedPay(ctx.input, prepared);

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const response = await ctx.runAttempt(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason:
      'UNCONFIRMED_REPEAT: an earlier payment of the same amount to this site is unconfirmed, and nobody approved this one after it, so nothing was filled. Call again to ask for approval',
  });
});

test('it fills nothing for a rule-allowed call prepared after the earlier unconfirmed purchase', async () => {
  const ctx = await setupTest();

  await seedPurchase(ctx.context, { status: 'unconfirmed', merchant: 'shop.example.org' });

  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const attempt = await ctx.queuePay(ctx.input, prepared);
  const response = await ctx.runAttempt(attempt);

  expect(response).toStrictEqual({
    kind: 'refused',
    reason:
      'UNCONFIRMED_REPEAT: an earlier payment of the same amount to this site is unconfirmed, and nobody approved this one after it, so nothing was filled. Call again to ask for approval',
  });
});

test('it asks the queue to try again later while an identical payment is filling', async () => {
  const ctx = await setupTest();
  const prepared = await ctx.preparePay(ctx.input);

  invariant('destinations' in prepared, 'the call was prepared');

  const first = await ctx.queuePay(ctx.input, prepared);
  const second = await ctx.queuePay(ctx.input, prepared);
  const [, waiting] = await Promise.all([ctx.runAttempt(first), ctx.runAttempt(second)]);

  expect(waiting).toStrictEqual({
    kind: 'refused_retryable',
    reason:
      'PAYING: another payment of the same amount to this site is filling now, so this one waits for its outcome',
  });
});
