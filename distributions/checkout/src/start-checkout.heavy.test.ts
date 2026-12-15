import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyDependencyClosure } from './test-utils/copy-dependency-closure.ts';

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
const allowed = await caller.run((api) => api.purchasing.buy({ merchant: 'seed-shop.example', method: 'credit-1', kind: 'store-credit', item: 'Seed trays', amount: 5 }));
const run = await caller.run((api) => api.purchasing.buy({ merchant: 'seed-shop.example', method: 'credit-1', kind: 'store-credit', item: 'Trowel', amount: 6 }));
const ledger = await import('@heynixie/ledger').then(() => 'present', () => 'absent');
console.log(JSON.stringify({ allowed: allowed.kind === 'done' && allowed.result.outcome === 'bought' ? allowed.result.purchase.confirmation : allowed.kind, kind: run.kind, usedUnits: budget.usedUnits(), ledger, stop: (await server.stop()).ok }));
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
