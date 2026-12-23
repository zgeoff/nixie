import { expect, test } from 'bun:test';
import type { PolicyInput } from '@heynixie/kernel';
import { allowAll } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildWalletFeature } from './build-wallet-feature.ts';

async function setupTest() {
  const judged: PolicyInput[] = [];
  const paid: string[] = [];

  const wallet = buildWalletFeature({
    currency: 'USD',
    findRate: (from) => (from === 'EUR' ? 1.08 : null),
    paid,
  });

  const testHost = await startTestHost({
    features: [wallet],
    workers: 'running',
    policy: (_wired, input) => {
      judged.push(input);

      return allowAll();
    },
  });

  const owner = testHost.capability(['wallet.add-card', 'wallet.save-page', 'wallet.pay']);

  return {
    judged,
    paid,
    addCard: async () => {
      const added = await owner.act('wallet.add-card', {});

      invariant(added.kind === 'done', `the card was not added: ${added.kind}`);

      return added.value.card;
    },
    addPage: async (total: string, currency: string) => {
      const saved = await owner.act('wallet.save-page', { host: 'seeds.example', total, currency });

      invariant(saved.kind === 'done', `the page was not saved: ${saved.kind}`);

      return saved.value.page;
    },
    pay: (page: string, card: string) => owner.act('wallet.pay', { page, card }),
  };
}

test('it pays a page and reports its price in dollars at the rate, the card it uses and the shop', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();
  const page = await ctx.addPage('25.00', 'EUR');

  await ctx.pay(page, card);

  expect(ctx.judged.at(-1)?.impact).toStrictEqual({
    changesData: true,
    undoable: false,
    destinations: [{ kind: 'host', id: 'seeds.example' }],
    contacts: [{ origin: 'https://seeds.example', within: null }],
    widensAccess: false,
    uses: [{ type: 'wallet.card', id: card }],
    price: 27,
  });
});

test('it reports no price for a page in a currency with no rate', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();
  const page = await ctx.addPage('5.00', 'XTS');

  await ctx.pay(page, card);

  expect(ctx.judged.at(-1)?.impact).toStrictEqual({
    changesData: true,
    undoable: false,
    destinations: [{ kind: 'host', id: 'seeds.example' }],
    contacts: [{ origin: 'https://seeds.example', within: null }],
    widensAccess: false,
    uses: [{ type: 'wallet.card', id: card }],
    price: null,
  });
});

test('it sends the payment for the page once the policy allows it', async () => {
  const ctx = await setupTest();
  const card = await ctx.addCard();
  const page = await ctx.addPage('12.00', 'USD');

  await ctx.pay(page, card);

  await waitFor(() => {
    expect(ctx.paid).toStrictEqual([page]);
  });
});
