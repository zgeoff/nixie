import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';

test.each([
  ['a new store', 0, 0],
  ['a store that ran the first of two', 1, 1],
  ['a store that ran every migration', 2, 0],
])('#readPendingMigrations counts what %s still has to run', async (_name, ranCount, pending) => {
  const migrations = ['one', 'two'].map((name) => ({
    name,
    up: (db: Kysely<unknown>) =>
      db.schema.createTable(`alpha_${name}`).addColumn('id', 'text').execute(),
  }));

  const store = await createTestStore([]);

  await store.runMigrations([{ name: 'alpha', migrations: migrations.slice(0, ranCount) }], 1000);

  const count = await store.readPendingMigrations([{ name: 'alpha', migrations }]);

  expect(count).toBe(pending);
});

test('#readPendingMigrations counts none for a plan that running would refuse', async () => {
  const store = await createTestStore([]);

  const first = {
    name: 'one',
    up: (db: Kysely<unknown>) =>
      db.schema.createTable('alpha_one').addColumn('id', 'text').execute(),
  };

  await store.runMigrations([{ name: 'alpha', migrations: [first] }], 1000);

  const changed = {
    name: 'one',
    up: (db: Kysely<unknown>) =>
      db.schema.createTable('alpha_one').addColumn('key', 'text').execute(),
  };

  const second = {
    name: 'two',
    up: (db: Kysely<unknown>) =>
      db.schema.createTable('alpha_two').addColumn('id', 'text').execute(),
  };

  const count = await store.readPendingMigrations([
    { name: 'alpha', migrations: [changed, second] },
  ]);

  expect(count).toBe(0);
});
