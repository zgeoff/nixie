import { expect } from 'bun:test';
import { NestedTransactionError } from '../nested-transaction-error.ts';
import {
  demoOwner,
  seedBlobs,
  seedCounters,
  seedEntries,
  seedItems,
  seedMissingLabels,
} from './demo-owner.ts';
import { outsideWaitCases } from './outside-wait-cases.ts';
import { readRejection } from './read-rejection.ts';
import { readTestCatalog } from './read-test-catalog.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

// The cases every engine must pass: the in-memory test store, and the worker dialect on a file.
const engineCases: readonly StoreCase[] = [
  {
    name: 'it commits the writes of work that resolves',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });
      });

      const items = await ctx.readItems();

      expect(items).toStrictEqual([{ id: 'item-1', label: 'kettle' }]);
    },
  },

  {
    name: 'it rolls back rows and schema changes when work throws, and rethrows',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        const tables = demoOwner.toTables(tx);

        await seedItems(tables, { id: 'item-1', label: null });

        await tables.schema.createTable('demo_extra').addColumn('id', 'text').execute();

        throw new Error('stop here');
      });

      const actual = await Promise.allSettled([writing]);

      expect(actual).toMatchObject([{ status: 'rejected', reason: { message: 'stop here' } }]);

      const catalog = await readTestCatalog(ctx.store);

      expect({
        items: await ctx.readItems(),
        tables: catalog.map((entry) => entry.name),
      }).toStrictEqual({
        items: [],
        tables: ['demo_blobs', 'demo_counters', 'demo_entries', 'demo_items', 'demo_lists'],
      });
    },
  },

  {
    name: 'it refuses a write transaction opened inside another',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(() =>
        ctx.store.withWriteTransaction(() => Promise.resolve(1)),
      );

      const refusal = await readRejection(writing);

      expect(refusal).toBeInstanceOf(NestedTransactionError);
    },
  },

  {
    name: 'it refuses a read transaction opened inside a write',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(() =>
        ctx.store.withReadTransaction(() => Promise.resolve(1)),
      );

      const refusal = await readRejection(writing);

      expect(refusal).toBeInstanceOf(NestedTransactionError);
    },
  },

  {
    name: 'it refuses a write through a handle kept after its transaction committed',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const kept = await ctx.store.withWriteTransaction((tx) =>
        Promise.resolve(demoOwner.toTables(tx)),
      );

      const writing = seedItems(kept, { id: 'late', label: null });

      const refusal = await readRejection(writing);

      expect(refusal).toMatchObject({
        message: expect.stringContaining('Transaction is already committed'),
      });
    },
  },

  {
    name: 'it refuses every write inside a read transaction',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const reading = ctx.store.withReadTransaction((tx) =>
        seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null }),
      );

      const refusal = await readRejection(reading);

      expect(refusal).toMatchObject({ message: expect.stringContaining('readonly') });
    },
  },

  {
    name: 'it lets a write follow a read transaction',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.readItems();

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null });
      });

      const items = await ctx.readItems();

      expect(items).toStrictEqual([{ id: 'item-1', label: null }]);
    },
  },

  {
    name: 'it loses no update when writers race, because one transaction runs at a time',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedCounters(demoOwner.toTables(tx), { id: 'count', total: 0 });
      });

      await Promise.all(
        Array.from({ length: 20 }, () =>
          ctx.store.withWriteTransaction(async (tx) => {
            const tables = demoOwner.toTables(tx);

            const row = await tables
              .selectFrom('demo_counters')
              .select('total')
              .executeTakeFirstOrThrow();

            await Promise.resolve();

            await seedCounters(tables, { id: 'count', total: row.total + 1 });
          }),
        ),
      );

      const counters = await ctx.store.withReadTransaction((tx) =>
        demoOwner.toTables(tx).selectFrom('demo_counters').selectAll().execute(),
      );

      expect(counters).toStrictEqual([{ id: 'count', total: 20 }]);
    },
  },

  {
    name: 'it says it is in a transaction only inside the work',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const seen: Record<string, boolean> = { before: ctx.store.isInTransaction() };

      await ctx.store.withWriteTransaction(async (tx) => {
        await Promise.resolve();

        seen['work'] = ctx.store.isInTransaction();

        tx.queueCommitHook(() => {
          seen['hook'] = ctx.store.isInTransaction();
        });
      });

      await ctx.store.withReadTransaction(() => {
        seen['read'] = ctx.store.isInTransaction();

        return Promise.resolve();
      });

      seen['after'] = ctx.store.isInTransaction();

      expect(seen).toStrictEqual({
        before: false,
        work: true,
        hook: false,
        read: true,
        after: false,
      });
    },
  },

  {
    name: 'it lets a timer set inside a transaction open its own once that one ends',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const later = Promise.withResolvers<void>();

      await ctx.store.withWriteTransaction((tx) => {
        tx.queueCommitHook(() => {
          setTimeout(() => {
            later.resolve(
              ctx.store.withWriteTransaction(async (inner) => {
                await seedItems(demoOwner.toTables(inner), { id: 'later', label: null });
              }),
            );
          }, 0);
        });

        return Promise.resolve();
      });

      await later.promise;

      const items = await ctx.readItems();

      expect(items).toStrictEqual([{ id: 'later', label: null }]);
    },
  },

  {
    name: 'it returns a blob byte for byte',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const row = await ctx.store.withWriteTransaction(async (tx) => {
        const tables = demoOwner.toTables(tx);

        await seedBlobs(tables, { id: 'blob-1', body: new Uint8Array([0, 1, 2, 254, 255, 0, 7]) });

        return tables.selectFrom('demo_blobs').select('body').executeTakeFirst();
      });

      expect(row).toStrictEqual({ body: new Uint8Array([0, 1, 2, 254, 255, 0, 7]) });
    },
  },

  {
    name: 'it reports how many rows an update changed',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const result = await ctx.store.withWriteTransaction(async (tx) => {
        const tables = demoOwner.toTables(tx);

        await seedItems(tables, [
          { id: 'a', label: null },
          { id: 'b', label: null },
          { id: 'c', label: 'done' },
        ]);

        return seedMissingLabels(tables, 'done');
      });

      expect(result.numUpdatedRows).toBe(2n);
    },
  },

  {
    name: 'it enforces foreign keys',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedEntries(demoOwner.toTables(tx), { id: 'entry-1', list_id: 'missing' });
      });

      const refusal = await readRejection(writing);

      expect(refusal).toMatchObject({
        message: expect.stringContaining('FOREIGN KEY constraint failed'),
      });
    },
  },

  {
    name: 'it refuses close inside a transaction and stays usable',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);
      const refusal = await readRejection(ctx.store.withWriteTransaction(() => ctx.store.close()));
      const items = await ctx.readItems();

      expect(refusal).toMatchObject({
        message: 'the store cannot close inside a transaction',
      });

      expect(items).toStrictEqual([]);
    },
  },

  {
    name: 'it closes twice without error and refuses a transaction after close',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.store.close();
      await ctx.store.close();

      const refusal = await readRejection(ctx.readItems());

      expect(refusal).toMatchObject({ message: expect.stringContaining('the store is closed') });
    },
  },

  {
    name: 'it lets a transaction queued before close finish',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: null });

        return 'written';
      });

      await ctx.store.close();

      const written = await writing;

      expect(written).toBe('written');
    },
  },

  {
    name: 'it refuses scrub inside a transaction',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(() => ctx.store.scrub());

      const refusal = await readRejection(writing);

      expect(refusal).toBeInstanceOf(NestedTransactionError);
    },
  },

  {
    name: 'it refuses scrub after close',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.store.close();

      const refusal = await readRejection(ctx.store.scrub());

      expect(refusal).toMatchObject({ message: expect.stringContaining('the store is closed') });
    },
  },

  {
    name: 'it refuses to run migrations inside a transaction',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(() => ctx.store.runMigrations([], 1000));

      const refusal = await readRejection(writing);

      expect(refusal).toBeInstanceOf(NestedTransactionError);
    },
  },
  {
    name: 'it commits work that runs many statements in nested savepoints, and runs its hook',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

        await tx.withSavepoint(async (inner) => {
          await seedItems(demoOwner.toTables(inner), { id: 'item-2', label: 'teapot' });

          await inner.withSavepoint(async (innermost) => {
            const tables = demoOwner.toTables(innermost);

            await seedItems(tables, { id: 'item-3', label: 'cup' });

            await tables.selectFrom('demo_items').selectAll().execute();

            await seedItems(tables, { id: 'item-4', label: 'saucer' });
          });
        });

        tx.queueCommitHook(() => {
          ran.push('hook');
        });
      });

      const items = await ctx.readItems();

      expect({ ids: items.map((item) => item.id), ran }).toStrictEqual({
        ids: ['item-1', 'item-2', 'item-3', 'item-4'],
        ran: ['hook'],
      });
    },
  },
];

export const storeContractCases: readonly StoreCase[] = [...engineCases, ...outsideWaitCases];

async function setupTest(openStore: OpenTestStore) {
  const store = await openStore({
    owners: [demoOwner],
    onCommitHookError: (error) => {
      throw error;
    },
  });

  return {
    store,
    readItems: () =>
      store.withReadTransaction((tx) =>
        demoOwner.toTables(tx).selectFrom('demo_items').selectAll().orderBy('id').execute(),
      ),
  };
}
