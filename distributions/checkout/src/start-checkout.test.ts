import { expect, onTestFinished, test } from 'bun:test';
import { fixedPolicy } from '@heynixie/fixtures';
import { createBudget } from '@heynixie/purchasing';
import { startCheckout } from './start-checkout.ts';

function setupTest(budget: ReturnType<typeof createBudget>) {
  const server = startCheckout({
    policy: fixedPolicy({ 'purchasing.buy': 'allow', 'purchasing.offers': 'allow' }),
    budget,
    actor: { id: 'shopper', role: 'owner' },
    merchant: {
      host: 'seed-shop.example',
      account: { id: 'credit-1', kind: 'store-credit', label: 'Seed Shop credit' },
      acceptedKinds: ['store-credit'],
      declineAboveUnits: 60,
    },
  });

  onTestFinished(async () => {
    await server.stop();
  });

  return server.ready;
}

test('it buys with the merchant account through the merchant checkout within the budget', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 90 });

  const ctx = await setupTest(budget);

  const run = await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Seed trays',
      amount: 10,
    }),
  );

  expect(run).toMatchObject({
    kind: 'done',
    result: { outcome: 'bought', purchase: { method: 'credit-1', amount: 10 } },
  });
});

test('it holds an 11-unit purchase after real purchases fill 90 of 100 units with no ledger installed', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const ctx = await setupTest(budget);

  await ctx.caller.run(async (api) => {
    await api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Greenhouse panel',
      amount: 50,
    });

    return api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Seed trays',
      amount: 40,
    });
  });

  const run = await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Trowel',
      amount: 11,
    }),
  );

  expect({
    kind: run.kind,
    charges: ctx.merchant.charges().length,
    usedUnits: budget.usedUnits(),
  }).toStrictEqual({
    kind: 'held',
    charges: 2,
    usedUnits: 90,
  });
});

test('it charges once and counts the spend once when the owner approves a held over-budget purchase', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 90 });

  const ctx = await setupTest(budget);

  await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Trowel',
      amount: 11,
    }),
  );

  const stepID = String(ctx.app.owner.pending()[0]?.id);

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  expect({
    answer: answer.kind,
    charges: ctx.merchant.charges().length,
    usedUnits: budget.usedUnits(),
  }).toStrictEqual({ answer: 'settled', charges: 1, usedUnits: 101 });
});

test('it charges nothing more when the owner approves the same held purchase again', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 90 });

  const ctx = await setupTest(budget);

  await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Trowel',
      amount: 11,
    }),
  );

  const stepID = String(ctx.app.owner.pending()[0]?.id);

  await ctx.app.owner.answer(stepID, 'approve');

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  expect({
    answer: answer.kind,
    charges: ctx.merchant.charges().length,
    usedUnits: budget.usedUnits(),
  }).toStrictEqual({ answer: 'already-settled', charges: 1, usedUnits: 101 });
});

test('it leaves the budget unchanged when the merchant declines a purchase', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const ctx = await setupTest(budget);

  const run = await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      kind: 'store-credit',
      item: 'Greenhouse',
      amount: 70,
    }),
  );

  expect({ run, usedUnits: budget.usedUnits() }).toMatchObject({
    run: { kind: 'stopped', steps: [{ operation: 'purchasing.buy', outcome: 'failed' }] },
    usedUnits: 0,
  });
});
