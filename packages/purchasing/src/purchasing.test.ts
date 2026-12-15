import { expect, test } from 'bun:test';
import type { Space } from '@heynixie/core';
import { assemble } from '@heynixie/core';
import { createBudget } from './create-budget.ts';
import { purchasing } from './purchasing.ts';

function setupTest() {
  const records = new Map<string, unknown>();

  const space: Space = {
    list: (schema) => Promise.resolve([...records.values()].map((record) => schema.parse(record))),
    read: (schema, id) => {
      const record = records.has(id) ? schema.parse(records.get(id)) : undefined;

      return Promise.resolve(record);
    },
    put: (value) => {
      records.set(value.id, value);

      return Promise.resolve(value);
    },
    putOnce: (key, value) => {
      records.set(key, records.get(key) ?? value);

      return Promise.resolve(value);
    },
    remove: (id) => {
      records.delete(id);

      return Promise.resolve();
    },
  };

  const shop = purchasing({
    space,
    budget: createBudget({ limitUnits: 100, usedUnits: 0 }),
    source: {
      methods: () => Promise.resolve([{ id: 'card-1', kind: 'card', label: 'Card ending 4242' }]),
    },
    checkout: {
      accepts: () => Promise.resolve(['card']),
      pay: (order) => Promise.resolve({ confirmation: `paid-${order.key}` }),
    },
  });

  const caller = assemble({ policy: () => 'allow', features: [shop] }).forActor({
    id: 'shopper',
    role: 'owner',
  });

  return { shop, caller };
}

test('it returns the confirmed purchase unchanged when a subscriber edits its copy and throws', async () => {
  const ctx = setupTest();

  ctx.shop.confirmed.subscribe(async (purchase) => {
    await Promise.resolve();

    purchase.amount = 0;
    throw new Error('subscriber failed');
  });

  const run = await ctx.caller.run((api) =>
    api.purchasing.buy({
      merchant: 'seed-shop.example',
      method: 'card-1',
      kind: 'card',
      item: 'Trowel',
      amount: 4,
    }),
  );

  expect(run).toMatchObject({
    kind: 'done',
    result: { outcome: 'bought', purchase: { amount: 4, method: 'card-1' } },
  });
});
