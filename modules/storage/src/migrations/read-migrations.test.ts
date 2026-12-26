import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';

test.each([
  ['a new store', 0, { ran: 0, pending: 0, refusal: null }],
  ['a store that ran the first of two', 1, { ran: 1, pending: 1, refusal: null }],
  ['a store that ran every migration', 2, { ran: 2, pending: 0, refusal: null }],
])('#readMigrations counts what %s ran and still has to run', async (_name, ranCount, counts) => {
  const migrations = ['one', 'two'].map((name) => ({
    name,
    up: (db: Kysely<unknown>) =>
      db.schema.createTable(`alpha_${name}`).addColumn('id', 'text').execute(),
  }));

  const store = await createTestStore([]);

  await store.runMigrations([{ name: 'alpha', migrations: migrations.slice(0, ranCount) }], 1000);

  const read = await store.readMigrations([{ name: 'alpha', migrations }]);

  expect(read).toStrictEqual(counts);
});

test.each([
  ['one owner', { alpha: 2 }, 2],
  ['two owners', { alpha: 2, beta: 1 }, 3],
])(
  '#readMigrations counts every migration a store of %s ran, given no owner',
  async (_name, counts, ran) => {
    const store = await createTestStore([]);

    await store.runMigrations(
      Object.entries(counts).map(([owner, count]) => ({
        name: owner,
        migrations: ['one', 'two'].slice(0, count).map((name) => ({
          name,
          up: (db: Kysely<unknown>) =>
            db.schema.createTable(`${owner}_${name}`).addColumn('id', 'text').execute(),
        })),
      })),
      1000,
    );

    const read = await store.readMigrations([]);

    expect(read).toStrictEqual({ ran, pending: 0, refusal: null });
  },
);

test('#readMigrations gives the refusal of a plan that running would refuse, and what ran', async () => {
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

  const read = await store.readMigrations([{ name: 'alpha', migrations: [changed, second] }]);

  expect(read).toStrictEqual({
    ran: 1,
    pending: 0,
    refusal: {
      kind: 'refused',
      reason: 'edited-revision',
      owner: 'alpha',
      detail: expect.stringContaining('one with different content'),
    },
  });
});
