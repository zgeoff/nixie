import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { buildCardField } from '../test-utils/create-fake-checkouts.ts';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return ctx;
}

test('it types the card, presses pay once, and keeps the purchase as paid', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', text: 'Thank you' });

  const result = await ctx.pay({ repeats: 'yearly' });
  const wallet = await ctx.readWallet();

  expect({ result, typed: ctx.browser.typed, charges: ctx.countCharges(), wallet }).toMatchObject({
    result: {
      kind: 'done',
      value: {
        status: 'paid',
        purchaseID: expect.any(String),
        charged: '8.98 USD',
        page: { text: 'Thank you' },
      },
    },
    typed: [
      { control: 'E1', value: '4242424242424242' },
      { control: 'E2', value: '04/29' },
      { control: 'E3', value: '737' },
    ],
    charges: 1,
    wallet: {
      purchases: [
        {
          shop: 'shop.example',
          amount: '8.00 EUR',
          charged: '8.98 USD',
          status: 'paid',
          item: 'one font licence',
          allowedBy: 'rule',
          repeats: 'yearly',
        },
      ],
    },
  });
});

test('it types each part of the card into the field of its own kind, in whatever order the page has them', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: 'card-code' }),
      buildCardField({ control: 'E2', role: 'card-number' }),
      buildCardField({ control: 'E3', role: 'card-expiry' }),
    ],
  });

  await ctx.pay();

  expect(ctx.browser.typed).toMatchObject([
    { control: 'E2', value: '4242424242424242' },
    { control: 'E3', value: '04/29' },
    { control: 'E1', value: '737' },
  ]);
});

test.each(['card-number', 'card-expiry', 'card-code'])(
  'it types no part of the card when the page has a field of another kind in place of its %s',
  async (missing) => {
    const ctx = await setupTest();

    const parts = [
      { control: 'E1', role: 'card-number' },
      { control: 'E2', role: 'card-expiry' },
      { control: 'E3', role: 'card-code' },
    ] as const;

    ctx.checkouts.show({
      viewID: 'vue_1',
      fields: parts.map((part) =>
        buildCardField({ control: part.control, role: part.role === missing ? null : part.role }),
      ),
    });

    const result = await ctx.pay();

    expect({ result, typed: ctx.browser.typed, charges: ctx.countCharges() }).toMatchObject({
      result: { kind: 'refused', refusal: { kind: 'no-card-field' } },
      typed: [],
      charges: 0,
    });
  },
);

test('it fills separate expiry controls and returns the receipt with an unconfirmed result', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: null }),
      buildCardField({ control: 'E2', role: null }),
      buildCardField({ control: 'E3', role: null }),
      buildCardField({ control: 'E5', role: null }),
    ],
    landing: { text: 'Thank you for your order' },
  });

  const result = await ctx.pay({
    card: { number: 'E1', expiryMonth: 'E2', expiryYear: 'E3', code: 'E5' },
  });

  expect({
    result,
    expiry: ctx.browser.typed.slice(1, 3),
    charges: ctx.countCharges(),
  }).toMatchObject({
    result: {
      kind: 'done',
      value: {
        status: 'unconfirmed',
        page: { text: 'Thank you for your order' },
        reason: expect.stringContaining('The checkout did not mark all the card fields'),
      },
    },
    expiry: [
      { control: 'E2', value: '04' },
      { control: 'E3', value: '29' },
    ],
    charges: 1,
  });
});

test('it leaves no part of the card in the log, in a result or in a kept page', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    text: 'Declined: {E1} {E2} {E3}',
    landing: { hasCardField: true, hasMoved: false },
  });

  const result = await ctx.pay();
  const words = await ctx.readWords();

  const written = [JSON.stringify(result), ...ctx.keptPages, words].join('\n');

  expect({
    kept: ctx.keptPages,
    hasNumber: written.includes('4242424242424242'),
    hasCode: written.includes('Declined') && /\b737\b/u.test(written),
  }).toStrictEqual({
    kept: [expect.stringContaining('Declined')],
    hasNumber: false,
    hasCode: false,
  });
});

test('it shows the shop, each payment frame, the total, the price and the card before you approve', async () => {
  const ctx = await setupTest();

  ctx.asks.add('wallet.pay');

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({
        control: 'E1',
        role: 'card-number',
        origin: 'https://pay.example',
        depth: 1,
      }),
      buildCardField({
        control: 'E2',
        role: 'card-expiry',
        origin: 'https://pay.example',
        depth: 1,
      }),
      buildCardField({
        control: 'E3',
        role: 'card-code',
        origin: 'https://code.example',
        depth: 1,
      }),
    ],
  });

  await ctx.pay({ repeats: 'monthly' });

  const [question] = await ctx.readQuestions();

  invariant(question?.description.kind === 'drawn', 'a card waits');

  expect(question.description.value).toStrictEqual({
    sentence: 'Pay 8.00 EUR for one font licence at shop.example with garden club card',
    approveLabel: 'Pay',
    fields: [
      { label: 'Shop', value: 'shop.example' },
      { label: 'Payment frame', value: 'https://pay.example' },
      { label: 'Payment frame', value: 'https://code.example' },
      { label: 'Amount', value: '8.00 EUR' },
      { label: 'Total on the page', value: '8.00 EUR' },
      { label: 'Price in dollars', value: '8.98 USD' },
      { label: 'Item', value: 'one font licence' },
      { label: 'Card', value: 'garden club card' },
      { label: 'Repeats', value: 'monthly' },
    ],
  });
});

test('it pays into the frames that you approved, and tells the browser that they are no bank’s check', async () => {
  const ctx = await setupTest();

  const frame = 'https://pay.example';

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: 'card-number', origin: frame, depth: 1 }),
      buildCardField({ control: 'E2', role: 'card-expiry', origin: frame, depth: 1 }),
      buildCardField({ control: 'E3', role: 'card-code', origin: frame, depth: 1 }),
    ],
  });

  const result = await ctx.pay();

  expect({ result, asked: ctx.checkouts.landingAsks }).toMatchObject({
    result: { kind: 'done', value: { status: 'paid' } },
    asked: [[frame]],
  });
});

test('it says that you approved a purchase whose card you answered', async () => {
  const ctx = await setupTest();

  ctx.asks.add('wallet.pay');
  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.pay();
  await ctx.approve();

  const wallet = await ctx.readWallet();

  expect(wallet.purchases).toMatchObject([{ status: 'paid', allowedBy: 'approval' }]);
});

test('it refuses once the card changed after you were asked', async () => {
  const ctx = await setupTest();

  const [entryID = ''] = ctx.held.keys();
  const card = ctx.held.get(entryID);

  invariant(card !== undefined, 'the card is held');

  ctx.checkouts.show({ viewID: 'vue_1' });

  // It changes once the call is queued, before its attempt reads it.
  ctx.onQueued(() => {
    ctx.held.set(entryID, { ...card, version: 2 });
  });

  const result = await ctx.pay();

  expect({ result, charges: ctx.countCharges() }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'card-changed' } },
    charges: 0,
  });
});

test('it charges nothing once another card of the same name took the place of the one you saw', async () => {
  const ctx = await setupTest();

  const [seen = ''] = ctx.held.keys();

  ctx.asks.add('wallet.pay');
  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.pay();

  const [question] = await ctx.readQuestions();

  invariant(question?.description.kind === 'drawn', 'a card waits');

  ctx.held.delete(seen);

  await ctx.addCard();

  await ctx.you().act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    choice: 'approve',
  });

  await waitForQuiet();

  expect(ctx.countCharges()).toBe(0);
});

test('it saves no checkout page or purchase when the total changes before typing', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', nowShows: '9.00 EUR', text: 'Pay 9.00 EUR' });

  const result = await ctx.pay();
  const wallet = await ctx.readWallet();

  expect({
    result,
    typed: ctx.browser.typed,
    kept: ctx.keptPages,
    purchases: wallet.purchases,
  }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'total-changed' } },
    typed: [],
    kept: [],
    purchases: [],
  });
});

test('it drops the item when the checkout refuses a payment after its action was forgotten', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', nowShows: '9.00 EUR', text: 'Pay 9.00 EUR' });

  const report = ctx.holdCheckoutReport();

  const pending = await ctx.assistant().act(
    'wallet.pay',
    {
      viewID: 'vue_1',
      submit: 'E9',
      amount: { value: '8.00', currency: 'EUR' },
      item: 'a folding easel',
    },
    { waitForOutcomeMs: 0 },
  );

  invariant(pending.kind === 'sending', pending.kind);

  await report.reached;

  const forgotten = await ctx.you().act('kernel.forget', {
    subject: { type: 'kernel.action', id: pending.actionID },
  });

  report.release();

  await waitForQuiet();

  const words = await ctx.readWords();
  const wallet = await ctx.readWallet();

  expect({
    result: forgotten.kind,
    charges: ctx.countCharges(),
    purchases: wallet.purchases,
    kept: words.includes('folding easel'),
  }).toStrictEqual({ result: 'done', charges: 0, purchases: [], kept: false });
});

test('it drops the pending item when the user forgets a queued payment', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1' });

  await ctx.you().act('kernel.pause', {});

  const pending = await ctx.assistant().act(
    'wallet.pay',
    {
      viewID: 'vue_1',
      submit: 'E9',
      amount: { value: '8.00', currency: 'EUR' },
      item: 'a folding easel',
    },
    { waitForOutcomeMs: 0 },
  );

  invariant(pending.kind === 'sending', pending.kind);

  const forgotten = await ctx.you().act('kernel.forget', {
    subject: { type: 'kernel.action', id: pending.actionID },
  });

  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  const words = await ctx.readWords();
  const wallet = await ctx.readWallet();

  expect({
    result: forgotten.kind,
    charges: ctx.countCharges(),
    purchases: wallet.purchases,
    kept: words.includes('folding easel'),
  }).toStrictEqual({ result: 'done', charges: 0, purchases: [], kept: false });
});

test.each([
  { action: 'forgotten', keepsAction: false },
  { action: 'present', keepsAction: true },
])(
  'it forgets an older refused payment’s item and private page with the action $action',
  async (row) => {
    const ctx = await startWalletHost({ keepsRefusedPage: true });

    await ctx.addCard();
    await ctx.readRates();

    ctx.checkouts.show({ viewID: 'vue_1', nowShows: '9.00 EUR' });

    const refused = await ctx.pay({ item: 'a book about marrows' });

    invariant(refused.kind === 'refused', refused.kind);

    await ctx.restart();

    if (!row.keepsAction) {
      const forgotten = await ctx.you().act('kernel.forget', {
        subject: { type: 'kernel.action', id: refused.actionID },
      });

      invariant(forgotten.kind === 'done', forgotten.kind);

      await ctx.cleanFiles();
      await ctx.restart();
    }

    const before = await ctx.readSavedPages();
    const itemID = await ctx.readPaymentItem(refused.actionID);

    const removed = await ctx.you().act('kernel.forget', {
      subject: { type: 'wallet.item', id: itemID },
    });

    invariant(removed.kind === 'done', removed.kind);

    await ctx.cleanFiles();
    await ctx.restart();

    const words = await ctx.readWords();
    const after = await ctx.readSavedPages();
    const items = await ctx.readItems();
    const wallet = await ctx.readWallet();
    const kinds = await ctx.readKinds();

    expect({
      before: before.map((read) => read.kind),
      after: after.map((read) => read.kind),
      items: items.map((read) => read.kind),
      started: kinds.includes('wallet.payment-started'),
      kept: words.includes('marrows'),
      files: ctx.countKeptFiles(),
      purchases: wallet.purchases,
    }).toStrictEqual({
      before: ['present'],
      after: ['erased'],
      items: ['erased'],
      started: true,
      kept: row.keepsAction,
      files: 0,
      purchases: [],
    });
  },
);

test('it keeps the refused input only in the payment action', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', nowShows: '9.00 EUR', text: 'Pay 9.00 EUR' });

  const refused = await ctx.pay({ item: 'a book about marrows' });

  invariant(refused.kind === 'refused', 'the total changed');

  const before = { words: await ctx.readWords(), files: ctx.countKeptFiles() };

  await ctx.you().actByName('kernel.forget', {
    subject: { type: 'kernel.action', id: refused.actionID },
  });

  await ctx.cleanFiles();

  const words = await ctx.readWords();

  expect({
    before: { hasItem: before.words.includes('marrows'), files: before.files },
    after: { hasItem: words.includes('marrows'), files: ctx.countKeptFiles() },
  }).toStrictEqual({
    before: { hasItem: true, files: 0 },
    after: { hasItem: false, files: 0 },
  });
});

test('it refuses the second of two equal calls once the first one paid and the page moved on', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    beforeSubmit: () => {
      ctx.checkouts.close('vue_1');
    },
  });

  const [one, two] = await Promise.all([ctx.pay(), ctx.pay()]);

  await waitForQuiet();

  expect({ kinds: [one.kind, two.kind].toSorted(), charges: ctx.countCharges() }).toStrictEqual({
    kinds: ['done', 'refused'],
    charges: 1,
  });
});
