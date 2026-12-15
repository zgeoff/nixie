import { onTestFinished } from 'bun:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Deletes the posting line from a copy of the commerce entry point, buys once through the copy in a
// child process, and returns the exit code and the JSON outcome it prints.
export function runWithoutPosting(usedUnits: number, amount: number): string {
  const source = readFileSync(join(import.meta.dir, '..', 'start-commerce.ts'), 'utf8');

  const removed = source
    .split('\n')
    .filter((line) => !line.includes('postConfirmed(shop.confirmed'))
    .join('\n');

  const variant = join(import.meta.dir, '..', `without-posting-${process.pid}.tmp.ts`);
  const main = join(import.meta.dir, '..', `without-posting-main-${process.pid}.tmp.ts`);

  writeFileSync(variant, removed);

  writeFileSync(
    main,
    `import { fixedPolicy } from '@heynixie/fixtures';
  import { createBudget } from '@heynixie/purchasing';
  import { startCommerce } from './without-posting-${process.pid}.tmp.ts';
  const budget = createBudget({ limitUnits: 100, usedUnits: ${usedUnits} });
  const server = startCommerce({
    policy: fixedPolicy({ 'purchasing.buy': 'allow', 'ledger.list': 'allow' }),
    budget,
    actor: { id: 'shopper', role: 'owner' },
    sites: [{ host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] }],
  });
  const shop = await server.ready;
  await shop.records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });
  const run = await shop.caller.run(async (api) => {
    await api.purchasing.buy({ merchant: 'seed-shop.example', method: 'card-1', kind: 'card', item: 'Trowel', amount: ${amount} });
    return api.ledger.list({});
  });
  console.log(JSON.stringify({ kind: run.kind, book: run.kind === 'done' ? run.result.length : null, submitted: shop.web.submitted().length, usedUnits: budget.usedUnits(), stop: (await server.stop()).ok }));
  `,
  );

  onTestFinished(() => {
    rmSync(variant, { force: true });
    rmSync(main, { force: true });
  });

  const child = Bun.spawnSync(['bun', main]);

  return `${child.exitCode} ${child.stdout.toString().trim()} ${child.stderr.toString().trim()}`.trim();
}
