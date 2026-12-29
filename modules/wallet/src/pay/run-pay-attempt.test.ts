import { expect, test } from 'bun:test';
import { buildCardField } from '../test-utils/create-fake-checkouts.ts';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost();

  await ctx.addCard();
  await ctx.readRates();

  return ctx;
}

test('it is unconfirmed, and keeps the page, when the fill stopped after it typed and before it pressed pay', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    beforeSubmit: () => {
      ctx.browser.changePage('vue_1', { shows: { E4: '80.00 EUR' } });
    },
  });

  const result = await ctx.pay();

  expect({ result, charges: ctx.countCharges(), kept: ctx.keptPages.length }).toMatchObject({
    result: {
      kind: 'done',
      value: {
        status: 'unconfirmed',
        reason: expect.stringContaining('the page may have sent the card on its own'),
      },
    },
    charges: 0,
    kept: 1,
  });
});

test('it records an unconfirmed payment without saving a page for a forgotten item', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { hasMoved: false, bankCheck: 'timeout' } });
  ctx.forgetItemAfterPress();

  const result = await ctx.pay();

  expect(result).toMatchObject({ kind: 'done', value: { status: 'unconfirmed' } });
  expect(ctx.keptPages).toHaveLength(1);

  // Let the unsaved stage expire before checking storage across a restart.
  ctx.clock.advance(2 * 60 * 60 * 1000);

  await ctx.cleanFiles();
  await ctx.restart();

  expect(ctx.countKeptFiles()).toBe(0);

  const wallet = await ctx.readWallet();
  const saved = await ctx.readSavedPages();

  expect(wallet.purchases).toMatchObject([{ status: 'unconfirmed' }]);
  expect(saved).toStrictEqual([]);
});

test('it is unconfirmed when nixie can’t read the page after pay was pressed', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: null });

  const result = await ctx.pay();

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      status: 'unconfirmed',
      reason: expect.stringContaining('could not read the page after that'),
    },
  });
});

test('it keeps an in-place replacement of unmarked checkout fields unconfirmed and asks before a repeat', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({ control: 'E1', role: null }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      buildCardField({ control: 'E3', role: 'card-code' }),
    ],
    landing: { hasMoved: false, hasCardField: false, text: 'The merchant declined the card.' },
  });

  const paid = await ctx.pay({ card: { number: 'E1' } });
  const repeat = await ctx.pay({ card: { number: 'E1' } });

  expect({ paid, repeat, charges: ctx.countCharges() }).toMatchObject({
    paid: { kind: 'done', value: { status: 'unconfirmed' } },
    repeat: { kind: 'asked' },
    charges: 1,
  });
});

test('it lets the browser check for a bank challenge at a form receiver that held no card fields', async () => {
  const ctx = await setupTest();

  const frame = 'https://fields.example';
  const receiver = 'https://receiver.example';

  ctx.checkouts.show({
    viewID: 'vue_1',
    fields: [
      buildCardField({
        control: 'E1',
        role: 'card-number',
        origin: frame,
        depth: 1,
        postsTo: receiver,
      }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      buildCardField({ control: 'E3', role: 'card-code' }),
    ],
  });

  await ctx.pay();

  expect({ landing: ctx.checkouts.landingAsks, destinations: ctx.places[0] }).toStrictEqual({
    landing: [[frame]],
    destinations: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'payment-frame', id: frame },
      { kind: 'payment-frame', id: receiver },
    ],
  });
});

test('it is unconfirmed when the browser fails after it got the card', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', failure: 'the guest went away' });

  const result = await ctx.pay();

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      status: 'unconfirmed',
      reason: expect.stringContaining('The computer stopped answering during the payment'),
    },
  });
});

test('it is unconfirmed while the bank’s check is open and says how to settle it', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', landing: { bankCheck: 'timeout' } });

  const result = await ctx.pay();
  const wallet = await ctx.readWallet();

  expect({ result, purchases: wallet.purchases, cards: wallet.cards }).toMatchObject({
    result: {
      kind: 'done',
      value: {
        status: 'unconfirmed',
        reason: expect.stringMatching(
          /receipt.*wallet_mark_paid.*wallet_mark_not_charged.*bank's app/u,
        ),
      },
    },
    purchases: [{ status: 'unconfirmed' }],

    // It counts until you mark it.
    cards: [{ spent: '8.98 USD' }],
  });
});

test.each(['passed', 'none'] as const)(
  'it returns the shop receipt when the bank check ends with %s',
  async (bankCheck) => {
    const ctx = await setupTest();

    ctx.checkouts.show({
      viewID: 'vue_1',
      text: 'Waiting for your bank',
      landing: { bankCheck, text: 'Order 42 confirmed' },
    });

    const result = await ctx.pay();

    expect(result).toMatchObject({
      value: { status: 'paid', page: { text: 'Order 42 confirmed' } },
    });
  },
);

test('it is paid, and leaves out the page of the bank’s check, once the check has passed', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({
    viewID: 'vue_1',
    text: 'Waiting for your bank',
    landing: { bankCheck: 'passed' },
  });

  const result = await ctx.pay();

  expect(result).toHaveProperty('value', {
    status: 'paid',
    purchaseID: expect.any(String),
    charged: '8.98 USD',
  });
});

test('it refuses, and keeps no purchase, when a control went before anything was typed', async () => {
  const ctx = await setupTest();

  ctx.checkouts.show({ viewID: 'vue_1', missing: ['E3'] });

  const result = await ctx.pay();
  const wallet = await ctx.readWallet();

  expect({ result, typed: ctx.browser.typed, purchases: wallet.purchases }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'page-changed' } },
    typed: [],
    purchases: [],
  });
});
