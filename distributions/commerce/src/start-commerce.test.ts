import { expect, onTestFinished, test } from 'bun:test';
import { openFakeBrowser } from '@heynixie/browser';
import { assemble } from '@heynixie/core';
import { fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { ledger } from '@heynixie/ledger';
import { openFakeMerchant } from '@heynixie/merchant';
import { createBudget, purchasing, withBudget } from '@heynixie/purchasing';
import { viaBrowser } from '@heynixie/purchasing-browser';
import { postConfirmed } from '@heynixie/purchasing-ledger';
import { fromVault } from '@heynixie/purchasing-vault';
import { vault } from '@heynixie/vault';
import { startCommerce } from './start-commerce.ts';

async function setupTest() {
  const store = await openMemoryStore();

  onTestFinished(async () => {
    await store.close();
  });

  const policy = fixedPolicy({
    'purchasing.buy': 'allow',
    'purchasing.offers': 'allow',
    'ledger.list': 'allow',
    'ledger.record': 'allow',
  });

  return { store, policy };
}

test('it buys with a vault card through the browser and posts one ledger entry', async () => {
  const server = startCommerce({
    policy: fixedPolicy({ 'purchasing.buy': 'allow', 'ledger.list': 'allow' }),
    budget: createBudget({ limitUnits: 100, usedUnits: 0 }),
    actor: { id: 'shopper', role: 'owner' },
    sites: [{ host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] }],
  });

  onTestFinished(async () => {
    await server.stop();
  });

  const shop = await server.ready;

  await shop.records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const run = await shop.caller.run(async (api) => {
    const bought = await api.purchasing.buy({
      merchant: 'seed-shop.example',
      item: 'Seed trays',
      amount: 12,
    });

    await shop.posting.idle();

    return { bought, book: await api.ledger.list({}) };
  });

  expect(run).toMatchObject({
    kind: 'done',
    result: {
      bought: { merchant: 'seed-shop.example', item: 'Seed trays', amount: 12, method: 'card-1' },
      book: [{ memo: 'seed-shop.example: Seed trays', amount: 12 }],
    },
  });
});

test('it keeps purchasing and posts nothing to the ledger once the posting line is removed', async () => {
  const ctx = await setupTest();

  const book = ledger(ctx.store.space('book'));
  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const web = openFakeBrowser([
    { host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] },
  ]);

  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: viaBrowser(web),
  });

  const app = assemble({
    policy: withBudget(ctx.policy, budget),
    features: [records, web.feature, book, shop],
  });

  const run = await app.forActor({ id: 'shopper', role: 'owner' }).run(async (api) => {
    await api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 });

    return api.ledger.list({});
  });

  expect(run).toMatchObject({ kind: 'done', result: [] });
});

test('it posts a confirmed purchase once under the purchase ID when the posting line is present', async () => {
  const ctx = await setupTest();

  const book = ledger(ctx.store.space('book'));
  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const web = openFakeBrowser([
    { host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] },
  ]);

  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: viaBrowser(web),
  });

  const app = assemble({
    policy: withBudget(ctx.policy, budget),
    features: [records, web.feature, book, shop],
  });

  const posting = postConfirmed(shop.confirmed, book.putOnce, new AbortController().signal);

  const run = await app.forActor({ id: 'shopper', role: 'owner' }).run(async (api) => {
    await api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 });
    await posting.close();

    return api.ledger.list({});
  });

  expect(run).toStrictEqual({
    kind: 'done',
    steps: [
      expect.objectContaining({ operation: 'purchasing.buy', outcome: 'done' }),
      expect.objectContaining({ operation: 'ledger.list', outcome: 'done' }),
    ],
    result: [{ id: String(run.steps[0]?.id), memo: 'seed-shop.example: Seed trays', amount: 12 }],
  });
});

test('it pays from a merchant account through the unchanged browser checkout when only the source is swapped', async () => {
  const ctx = await setupTest();

  const merchant = openFakeMerchant({
    host: 'seed-shop.example',
    account: { id: 'credit-1', kind: 'store-credit', label: 'Seed Shop credit' },
    acceptedKinds: ['store-credit'],
  });

  const web = openFakeBrowser([
    { host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card', 'store-credit'] },
  ]);

  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: merchant.source,
    checkout: viaBrowser(web),
  });

  const app = assemble({ policy: withBudget(ctx.policy, budget), features: [web.feature, shop] });

  await app
    .forActor({ id: 'shopper', role: 'owner' })
    .run((api) =>
      api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 }),
    );

  expect({ browser: web.submitted(), merchant: merchant.charges() }).toStrictEqual({
    browser: [
      {
        key: expect.any(String),
        host: 'seed-shop.example',
        item: 'Seed trays',
        amount: 12,
        methodKind: 'store-credit',
        confirmation: 'web-1',
      },
    ],
    merchant: [],
  });
});

test('it charges the vault card through the merchant checkout when only the checkout is swapped', async () => {
  const ctx = await setupTest();

  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const merchant = openFakeMerchant({
    host: 'seed-shop.example',
    account: { id: 'credit-1', kind: 'store-credit', label: 'Seed Shop credit' },
    acceptedKinds: ['card', 'store-credit'],
  });

  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: merchant.checkout,
  });

  const app = assemble({ policy: withBudget(ctx.policy, budget), features: [records, shop] });

  await app
    .forActor({ id: 'shopper', role: 'owner' })
    .run((api) =>
      api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 }),
    );

  expect(merchant.charges()).toStrictEqual([
    { key: expect.any(String), item: 'Seed trays', amount: 12, method: 'card-1' },
  ]);
});

test('it offers no purchase and charges nothing when the source and checkout share no payment kind', async () => {
  const ctx = await setupTest();

  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const merchant = openFakeMerchant({
    host: 'seed-shop.example',
    account: { id: 'credit-1', kind: 'store-credit', label: 'Seed Shop credit' },
    acceptedKinds: ['store-credit'],
  });

  const budget = createBudget({ limitUnits: 100, usedUnits: 0 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: merchant.checkout,
  });

  const app = assemble({ policy: withBudget(ctx.policy, budget), features: [records, shop] });

  const run = await app.forActor({ id: 'shopper', role: 'owner' }).run(async (api) => {
    const offers = await api.purchasing.offers({ merchant: 'seed-shop.example' });

    if (offers.length > 0) {
      return offers;
    }

    return api.purchasing.buy({
      merchant: 'seed-shop.example',
      item: 'Seed trays',
      amount: 12,
    });
  });

  expect({ run, charges: merchant.charges(), usedUnits: budget.usedUnits() }).toMatchObject({
    run: {
      kind: 'stopped',
      steps: [
        { operation: 'purchasing.offers', outcome: 'done' },
        { operation: 'purchasing.buy', outcome: 'failed' },
      ],
    },
    charges: [],
    usedUnits: 0,
  });
});

test('it settles a purchase in flight before stop closes the browser, then refuses new runs', async () => {
  const server = startCommerce({
    policy: fixedPolicy({ 'purchasing.buy': 'allow', 'ledger.list': 'allow' }),
    budget: createBudget({ limitUnits: 100, usedUnits: 0 }),
    actor: { id: 'shopper', role: 'owner' },
    sites: [{ host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] }],
  });

  const shop = await server.ready;

  await shop.records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const buying = shop.caller.run(
    async (api) =>
      await api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 }),
  );

  const stopping = server.stop();

  const late = await shop.caller.run(async (api) => await api.describe('ledger'));
  const [bought, report] = await Promise.all([buying, stopping]);

  expect({ bought: bought.kind, report, late }).toStrictEqual({
    bought: 'stopped',
    report: { ok: true, cleanupErrors: [] },
    late: { kind: 'stopped', steps: [], reason: 'not admitted: host is stopping' },
  });
});

test('it holds an 11-unit purchase with 90 of 100 units used while the ledger posting line is present', async () => {
  const ctx = await setupTest();

  const book = ledger(ctx.store.space('book'));
  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const web = openFakeBrowser([
    { host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] },
  ]);

  const budget = createBudget({ limitUnits: 100, usedUnits: 90 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: viaBrowser(web),
  });

  const app = assemble({
    policy: withBudget(ctx.policy, budget),
    features: [records, web.feature, book, shop],
  });

  const posting = postConfirmed(shop.confirmed, book.putOnce, new AbortController().signal);

  onTestFinished(async () => {
    await posting.close();
  });

  const run = await app
    .forActor({ id: 'shopper', role: 'owner' })
    .run((api) =>
      api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 11 }),
    );

  expect({
    kind: run.kind,
    submitted: web.submitted(),
    usedUnits: budget.usedUnits(),
  }).toStrictEqual({
    kind: 'held',
    submitted: [],
    usedUnits: 90,
  });
});

test('it holds an 11-unit purchase with 90 of 100 units used after the ledger and its posting line are removed', async () => {
  const ctx = await setupTest();

  const records = vault(ctx.store.space('records'));

  await records.writeMethod({ id: 'card-1', kind: 'card', label: 'Card ending 4242' });

  const web = openFakeBrowser([
    { host: 'seed-shop.example', title: 'Seed Shop', acceptedKinds: ['card'] },
  ]);

  const budget = createBudget({ limitUnits: 100, usedUnits: 90 });

  const shop = purchasing({
    space: ctx.store.space('purchases'),
    budget,
    source: fromVault(records),
    checkout: viaBrowser(web),
  });

  const app = assemble({
    policy: withBudget(ctx.policy, budget),
    features: [records, web.feature, shop],
  });

  const run = await app
    .forActor({ id: 'shopper', role: 'owner' })
    .run((api) =>
      api.purchasing.buy({ merchant: 'seed-shop.example', item: 'Seed trays', amount: 11 }),
    );

  expect({
    kind: run.kind,
    submitted: web.submitted(),
    usedUnits: budget.usedUnits(),
  }).toStrictEqual({
    kind: 'held',
    submitted: [],
    usedUnits: 90,
  });
});
