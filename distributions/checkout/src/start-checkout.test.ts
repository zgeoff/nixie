import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedPolicy } from '@heynixie/fixtures';
import { createBudget } from '@heynixie/purchasing';
import { startCheckout } from './start-checkout.ts';
import { copyDependencyClosure } from './test-utils/copy-dependency-closure.ts';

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
      item: 'Seed trays',
      amount: 10,
    }),
  );

  expect(run).toMatchObject({ kind: 'done', result: { method: 'credit-1', amount: 10 } });
});

test('it holds an 11-unit purchase after real purchases fill 90 of 100 units with no ledger installed', async () => {
  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const ctx = await setupTest(budget);

  await ctx.caller.run(async (api) => {
    await api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      item: 'Greenhouse panel',
      amount: 50,
    });

    return api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
      item: 'Seed trays',
      amount: 40,
    });
  });

  const run = await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'credit-1',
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
      item: 'Greenhouse',
      amount: 70,
    }),
  );

  expect({ run, usedUnits: budget.usedUnits() }).toMatchObject({
    run: { kind: 'stopped', steps: [{ operation: 'purchasing.buy', outcome: 'failed' }] },
    usedUnits: 0,
  });
});

test('it declares a dependency closure with no ledger, vault or browser package', () => {
  const target = mkdtempSync(join(tmpdir(), 'checkout-closure-'));

  onTestFinished(() => {
    rmSync(target, { recursive: true, force: true });
  });

  expect(copyDependencyClosure(join(import.meta.dir, '..'), target)).toStrictEqual([
    '@heynixie/core',
    '@heynixie/distribution-checkout',
    '@heynixie/fixtures',
    '@heynixie/merchant',
    '@heynixie/purchasing',
  ]);
});

test('it holds an over-budget purchase from a folder that holds only its declared packages', () => {
  const target = mkdtempSync(join(tmpdir(), 'checkout-alone-'));

  onTestFinished(() => {
    rmSync(target, { recursive: true, force: true });
  });

  copyDependencyClosure(join(import.meta.dir, '..'), target);

  writeFileSync(
    join(target, 'main.ts'),
    `import { startCheckout } from '@heynixie/distribution-checkout';
import { fixedPolicy } from '@heynixie/fixtures';
import { createBudget } from '@heynixie/purchasing';
const budget = createBudget({ limitUnits: 100, usedUnits: 90 });
const server = startCheckout({
  policy: fixedPolicy({ 'purchasing.buy': 'allow' }),
  budget,
  actor: { id: 'shopper', role: 'owner' },
  merchant: { host: 'seed-shop.example', account: { id: 'credit-1', kind: 'store-credit', label: 'Seed Shop credit' }, acceptedKinds: ['store-credit'] },
});
const { caller } = await server.ready;
const allowed = await caller.run((api) => api.purchasing.buy({ merchant: 'seed-shop.example', method: 'credit-1', item: 'Seed trays', amount: 5 }));
const run = await caller.run((api) => api.purchasing.buy({ merchant: 'seed-shop.example', method: 'credit-1', item: 'Trowel', amount: 6 }));
const ledger = await import('@heynixie/ledger').then(() => 'present', () => 'absent');
console.log(JSON.stringify({ allowed: allowed.kind === 'done' ? allowed.result.confirmation : allowed.kind, kind: run.kind, usedUnits: budget.usedUnits(), ledger, stop: (await server.stop()).ok }));
`,
  );

  const child = Bun.spawnSync(['bun', 'main.ts'], { cwd: target });

  expect({ exitCode: child.exitCode, stdout: child.stdout.toString().trim() }).toStrictEqual({
    exitCode: 0,
    stdout: expect.stringMatching(
      /^\{"allowed":"merchant-[^"]+","kind":"held","usedUnits":95,"ledger":"absent","stop":true\}$/u,
    ),
  });
});
