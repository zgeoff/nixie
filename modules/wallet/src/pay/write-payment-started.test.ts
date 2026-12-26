import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { startWalletHost } from '../test-utils/start-wallet-host.ts';

async function setupTest() {
  const ctx = await startWalletHost({ workers: 'running' });

  const hourMs = 60 * 60_000;

  await ctx.addCard();

  await waitForQuiet();

  ctx.checkouts.show({ viewID: 'vue_1' });

  return {
    ...ctx,
    hourMs,

    // Pays while nixie is killed at the moment, and starts it again. Nobody hears the killed call.
    payAndCrash: async (...at: Parameters<typeof ctx.crashAt>) => {
      const restarted = ctx.crashAt(...at);

      void ctx.pay();

      await restarted;
      await waitForQuiet();
    },

    // Past every retry that the kernel would make.
    passRetries: async () => {
      for (let hour = 0; hour < 4; hour += 1) {
        await ctx.pass(hourMs);
      }
    },
  };
}

test('it charges nothing when nixie is killed right before the note, and refuses once the checkout is closed', async () => {
  const ctx = await setupTest();

  await ctx.payAndCrash('before-note');
  await ctx.passRetries();

  const wallet = await ctx.readWallet();
  const kinds = await ctx.readKinds();

  expect({ charges: ctx.countCharges(), purchases: wallet.purchases, kinds }).toStrictEqual({
    charges: 0,
    purchases: [],
    kinds: ['wallet.item-kept'],
  });
});

test.each([
  { moment: 'after-note', charges: 0 },
  { moment: 'after-press', charges: 1 },
] as const)(
  'it never tries a payment again when nixie is killed $moment, even with the checkout still open',
  async (row) => {
    const ctx = await setupTest();

    await ctx.payAndCrash(row.moment, 'open');
    await ctx.passRetries();

    const wallet = await ctx.readWallet();
    const questions = await ctx.readQuestions();

    expect({ charges: ctx.countCharges(), questions, purchases: wallet.purchases }).toMatchObject({
      charges: row.charges,
      questions: [],
      purchases: [{ status: 'unconfirmed', amount: '8.00 EUR' }],
    });
  },
);

test('it tells the thread that paid when a crash cut the payment off', async () => {
  const ctx = await setupTest();

  await ctx.payAndCrash('after-press');
  await ctx.pass(ctx.hourMs);

  const messages = await ctx.readMessages();

  expect(messages).toStrictEqual([
    {
      type: 'wallet.unconfirmed',
      value: {
        purchase: expect.stringMatching(/^pur_/u),
        amount: '8.00 EUR',
        shop: 'shop.example',
        ownerName: 'marlow',
      },
    },
  ]);
});

test('it keeps a payment of a restored copy as unconfirmed, because the note may have come later', async () => {
  const ctx = await setupTest();

  await ctx.payAndCrash('before-note', 'open');
  await ctx.writeRestored(ctx.clock.now());
  await ctx.you().actByName('kernel.resume', {});

  await waitForQuiet();

  await ctx.passRetries();

  const wallet = await ctx.readWallet();

  expect({ charges: ctx.countCharges(), purchases: wallet.purchases }).toMatchObject({
    charges: 0,
    purchases: [{ status: 'unconfirmed' }],
  });
});
