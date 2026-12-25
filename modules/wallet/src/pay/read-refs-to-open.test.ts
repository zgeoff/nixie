import { expect, test } from 'bun:test';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

test('it gives the three secrets of your only card, or of the one that the call names', async () => {
  const ctx = await startWalletHost();

  const input = {
    viewID: 'vue_1',
    submit: 'E9',
    amount: { value: '8.00', currency: 'EUR' },
    item: 'one font licence',
  };

  const first = await ctx.addCard();
  const only = await ctx.readRefsToOpen(input);
  const second = await ctx.addCard('work card');
  const named = await ctx.readRefsToOpen({ ...input, entryID: second });

  expect({ only, named }).toStrictEqual({
    only: [...(ctx.held.get(first)?.refs ?? [])],
    named: [...(ctx.held.get(second)?.refs ?? [])],
  });
});

test('it opens nothing for an input that is no payment', async () => {
  const ctx = await startWalletHost();
  const entryID = await ctx.addCard();
  const refs = await ctx.readRefsToOpen({ entryID });

  expect(refs).toStrictEqual([]);
});

test.each([
  { title: 'a card that you don’t have', card: { entryID: 'card-9' } },
  { title: 'no card while you have two', card: {} },
])('it opens nothing for $title', async (row) => {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.addCard('work card');

  const refs = await ctx.readRefsToOpen({
    viewID: 'vue_1',
    submit: 'E9',
    amount: { value: '8.00', currency: 'EUR' },
    item: 'one font licence',
    ...row.card,
  });

  expect(refs).toStrictEqual([]);
});
