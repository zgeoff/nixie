import { expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import { createTestStore } from '../test-utils/create-test-store.ts';

async function setupTest() {
  const store = await createTestStore([]);

  return {
    store,

    // Runs the first `count` of two migrations for each owner.
    runOwners: (counts: Readonly<Record<string, number>>) =>
      store.runMigrations(
        Object.entries(counts).map(([owner, count]) => ({
          name: owner,
          migrations: ['one', 'two'].slice(0, count).map((name) => ({
            name,
            up: (db: Kysely<unknown>) =>
              db.schema.createTable(`${owner}_${name}`).addColumn('id', 'text').execute(),
          })),
        })),
        1000,
      ),
  };
}

test.each([
  ['a new store', {}, 0],
  ['a store that ran one owner', { alpha: 2 }, 2],
  ['a store that ran two owners', { alpha: 2, beta: 1 }, 3],
])('#readSchemaVersion counts every migration %s ran', async (_name, counts, version) => {
  const ctx = await setupTest();

  await ctx.runOwners(counts);

  const counted = await ctx.store.readSchemaVersion();

  expect(counted).toBe(version);
});
