import { expect, test } from 'bun:test';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

test('it erases what you bought and the page of a failed fill, and keeps the amounts', async () => {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true, hasMoved: false } });

  const paid = await ctx.pay({ item: 'a book about marrows' });

  const purchaseID = paid.kind === 'done' ? paid.value.purchaseID : paid.kind;

  // A result that showed the item goes too.
  await ctx.assistant().act('wallet.read', {});

  const before = await ctx.readWords();

  const filesBefore = ctx.countKeptFiles();

  const forgotten = await ctx.you().actByName('wallet.forget', { purchaseID });

  await ctx.cleanFiles();

  const after = await ctx.readWords();
  const wallet = await ctx.readWallet();

  expect({
    before: before.includes('marrows'),
    files: [filesBefore, ctx.countKeptFiles()],
    forgotten,
    after: after.includes('marrows'),
    purchases: wallet.purchases,
    spent: wallet.cards[0]?.spent,
  }).toMatchObject({
    before: true,
    files: [1, 0],
    forgotten: { kind: 'done' },
    after: false,
    purchases: [{ purchaseID, item: null, shop: 'shop.example', charged: '8.98 USD' }],
    spent: '8.98 USD',
  });
});

test('it refuses an ID that names no purchase', async () => {
  const ctx = await startWalletHost();
  const result = await ctx.you().actByName('wallet.forget', { purchaseID: 'pur_none' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-purchase' } });
});
