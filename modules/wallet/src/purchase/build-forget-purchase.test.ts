import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

test.each([
  { status: 'paid', hasCardField: false, files: 0 },
  { status: 'unconfirmed', hasCardField: true, files: 1 },
])(
  'it keeps a $status purchase after forgetting the payment action and restarting',
  async (row) => {
    const ctx = await startWalletHost();

    await ctx.addCard();
    await ctx.readRates();

    ctx.checkouts.show({
      viewID: 'vue_1',
      landing: { hasCardField: row.hasCardField, hasMoved: !row.hasCardField },
    });

    const paid = await ctx.pay({ item: 'a folding easel' });

    invariant(paid.kind === 'done', paid.kind);

    const forgotten = await ctx.you().act('kernel.forget', {
      subject: { type: 'kernel.action', id: paid.actionID },
    });

    await ctx.cleanFiles();
    await ctx.restart();

    const wallet = await ctx.readWallet();

    expect({
      forgotten: forgotten.kind,
      purchases: wallet.purchases,
      files: ctx.countKeptFiles(),
    }).toMatchObject({
      forgotten: 'done',
      purchases: [{ item: 'a folding easel', status: row.status, charged: '8.98 USD' }],
      files: row.files,
    });
  },
);

test('it erases what you bought and its private checkout page, and keeps the amounts', async () => {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasCardField: true, hasMoved: false } });

  const paid = await ctx.pay({ item: 'a book about marrows' });

  const purchaseID = paid.kind === 'done' ? paid.value.purchaseID : paid.kind;

  // The previous result stays in activity.
  await ctx.assistant().act('wallet.read', {});

  const before = await ctx.readWords();

  const filesBefore = ctx.countKeptFiles();

  const forgotten = await ctx.you().actByName('wallet.forget', { purchaseID });

  await ctx.cleanFiles();
  await ctx.restart();

  const items = await ctx.readItems();
  const pages = await ctx.readSavedPages();
  const after = await ctx.readWords();
  const wallet = await ctx.readWallet();

  expect({
    before: before.includes('marrows'),
    files: [filesBefore, ctx.countKeptFiles()],
    items: items.map((item) => item.kind),
    pages: pages.map((page) => page.kind),
    forgotten,
    after: after.includes('marrows'),
    purchases: wallet.purchases,
    spent: wallet.cards[0]?.spent,
  }).toMatchObject({
    before: true,
    files: [1, 0],
    items: ['erased'],
    pages: ['erased'],
    forgotten: { kind: 'done' },
    after: true,
    purchases: [{ purchaseID, item: null, shop: 'shop.example', charged: '8.98 USD' }],
    spent: '8.98 USD',
  });
});

test('it refuses an ID that names no purchase', async () => {
  const ctx = await startWalletHost();
  const result = await ctx.you().actByName('wallet.forget', { purchaseID: 'pur_none' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-purchase' } });
});
