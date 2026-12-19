import { expect } from 'bun:test';
import { CompiledQuery, sql } from 'kysely';
import { demoOwner, seedItems } from './demo-owner.ts';
import { readRejection } from './read-rejection.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

const openSavepointMessage =
  'a savepoint is open on this transaction; use the handle that savepoint gave you';

// Savepoints and commit hooks, which every engine must pass: the in-memory test store, and the
// worker dialect on a file.
export const commitScopeCases: readonly StoreCase[] = [
  {
    name: 'it runs commit hooks after the commit, in queue order, and in the order writers committed',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      await Promise.all(
        ['a', 'b', 'c'].map((writer) =>
          ctx.store.withWriteTransaction(async (tx) => {
            tx.queueCommitHook(() => {
              ran.push(`${writer}1`);
            });

            await seedItems(demoOwner.toTables(tx), { id: writer, label: null });

            tx.queueCommitHook(() => {
              ran.push(`${writer}2`);
            });
          }),
        ),
      );

      expect(ran).toStrictEqual(['a1', 'a2', 'b1', 'b2', 'c1', 'c2']);
    },
  },

  {
    name: 'it runs no commit hook when the transaction rolls back',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      const writing = ctx.store.withWriteTransaction((tx) => {
        tx.queueCommitHook(() => {
          ran.push('hook');
        });

        return Promise.reject(new Error('stop here'));
      });

      await Promise.allSettled([writing]);

      expect(ran).toStrictEqual([]);
    },
  },

  {
    name: 'it rolls back a savepoint that throws, drops its hooks, and keeps the outer writes and hooks',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'outer', label: null });

        tx.queueCommitHook(() => {
          ran.push('outer');
        });

        const saving = tx.withSavepoint(async (inner) => {
          await seedItems(demoOwner.toTables(inner), { id: 'inner', label: null });

          inner.queueCommitHook(() => {
            ran.push('inner');
          });

          throw new Error('inner failed');
        });

        await Promise.allSettled([saving]);
      });

      expect({ items: await ctx.readItems(), ran }).toStrictEqual({
        items: [{ id: 'outer', label: null }],
        ran: ['outer'],
      });
    },
  },

  {
    name: 'it drops the writes and hooks of a released savepoint inside one that rolls back',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'level-0', label: null });

        tx.queueCommitHook(() => {
          ran.push('level-0');
        });

        await tx.withSavepoint(async (first) => {
          await seedItems(demoOwner.toTables(first), { id: 'level-1', label: null });

          first.queueCommitHook(() => {
            ran.push('level-1');
          });

          const saving = first.withSavepoint(async (second) => {
            second.queueCommitHook(() => {
              ran.push('level-2');
            });

            await second.withSavepoint(async (third) => {
              await seedItems(demoOwner.toTables(third), { id: 'level-3', label: null });

              third.queueCommitHook(() => {
                ran.push('level-3');
              });
            });

            throw new Error('level 2 failed');
          });

          await Promise.allSettled([saving]);
        });
      });

      expect({ items: await ctx.readItems(), ran }).toStrictEqual({
        items: [
          { id: 'level-0', label: null },
          { id: 'level-1', label: null },
        ],
        ran: ['level-0', 'level-1'],
      });
    },
  },

  {
    name: 'it rolls back a covering savepoint whose joined write failed, even when work caught it, and rethrows that error',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      const covering = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'outer', label: null });

        const saving = tx.withSavepoint(
          async (cover) => {
            await seedItems(demoOwner.toTables(cover), { id: 'covered', label: null });

            const joining = cover.withSavepoint(
              async (joined) => {
                await seedItems(demoOwner.toTables(joined), { id: 'joined', label: null });

                joined.queueCommitHook(() => {
                  ran.push('joined');
                });

                throw new Error('the joined write failed');
              },
              { joins: true },
            );

            await Promise.allSettled([joining]);
          },
          { covers: true },
        );

        return Promise.allSettled([saving]);
      });

      const [settled] = await covering;

      expect({ settled, items: await ctx.readItems(), ran }).toMatchObject({
        settled: { status: 'rejected', reason: { message: 'the joined write failed' } },
        items: [{ id: 'outer', label: null }],
        ran: [],
      });
    },
  },

  {
    name: 'it gives a joined write inside a savepoint that covers nothing a savepoint of its own',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'outer', label: null });

        await tx.withSavepoint(async (plain) => {
          await seedItems(demoOwner.toTables(plain), { id: 'plain', label: null });

          const joining = plain.withSavepoint(
            async (joined) => {
              await seedItems(demoOwner.toTables(joined), { id: 'joined', label: null });

              throw new Error('the joined write failed');
            },
            { joins: true },
          );

          await Promise.allSettled([joining]);
        });
      });

      const items = await ctx.readItems();

      expect(items).toStrictEqual([
        { id: 'outer', label: null },
        { id: 'plain', label: null },
      ]);
    },
  },

  {
    name: 'it rolls back a write transaction whose joined write failed, even when work caught it, and rethrows that error',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'outer', label: null });

        const joining = tx.withSavepoint(
          async (joined) => {
            await seedItems(demoOwner.toTables(joined), { id: 'joined', label: null });

            throw new Error('the joined write failed');
          },
          { joins: true },
        );

        await Promise.allSettled([joining]);
      });

      const refusal = await readRejection(writing);
      const items = await ctx.readItems();

      expect({ message: readMessage(refusal), items }).toStrictEqual({
        message: 'the joined write failed',
        items: [],
      });
    },
  },

  {
    name: 'it reports a hook that throws, runs the later hooks, and returns the result of the write',
    run: async (openStore) => {
      const errors: unknown[] = [];
      const ran: string[] = [];

      const store = await openStore({
        owners: [demoOwner],
        onCommitHookError: (error) => {
          errors.push(error);
        },
      });

      const result = await store.withWriteTransaction((tx) => {
        tx.queueCommitHook(() => {
          throw new Error('hook failed');
        });

        tx.queueCommitHook(() => {
          ran.push('second');
        });

        return Promise.resolve('written');
      });

      expect({ result, errors, ran }).toStrictEqual({
        result: 'written',
        errors: [expect.objectContaining({ message: 'hook failed' })],
        ran: ['second'],
      });
    },
  },

  {
    name: "it refuses a savepoint opened beside an open one, so a failed savepoint's writes never commit",
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const outcome = await ctx.store.withWriteTransaction(async (tx) => {
        const settled = await Promise.allSettled([
          tx.withSavepoint(async (first) => {
            await seedItems(demoOwner.toTables(first), { id: 'first', label: null });
          }),
          tx.withSavepoint(async (second) => {
            await seedItems(demoOwner.toTables(second), { id: 'second', label: null });

            throw new Error('second failed');
          }),
        ]);

        return settled.map((result) =>
          result.status === 'rejected' ? readMessage(result.reason) : 'fulfilled',
        );
      });

      const items = await ctx.readItems();

      expect({ outcome, items }).toStrictEqual({
        outcome: ['fulfilled', openSavepointMessage],
        items: [{ id: 'first', label: null }],
      });
    },
  },

  {
    name: 'it refuses a hook queued on the outer handle while a savepoint is open, and keeps none of its writes',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      const outcome = await ctx.store.withWriteTransaction(async (tx) => {
        const saving = tx.withSavepoint(async (inner) => {
          await seedItems(demoOwner.toTables(inner), { id: 'inner', label: null });

          tx.queueCommitHook(() => {
            ran.push('outer handle');
          });
        });

        const [settled] = await Promise.allSettled([saving]);

        return settled.status === 'rejected' ? readMessage(settled.reason) : 'fulfilled';
      });

      const items = await ctx.readItems();

      expect({ outcome, ran, items }).toStrictEqual({
        outcome: openSavepointMessage,
        ran: [],
        items: [],
      });
    },
  },

  {
    name: "it reports a hook that returns a promise, and that promise's rejection",
    run: async (openStore) => {
      const errors: unknown[] = [];
      const reported = Promise.withResolvers<void>();

      const store = await openStore({
        owners: [demoOwner],
        onCommitHookError: (error) => {
          errors.push(error);

          if (errors.length === 2) {
            reported.resolve();
          }
        },
      });

      await store.withWriteTransaction((tx) => {
        // The hook's type lets a caller queue a function that returns something, such as a promise.
        const queueHook: (hook: () => unknown) => void = tx.queueCommitHook;

        queueHook(() => Promise.reject(new Error('async hook failed')));

        return Promise.resolve();
      });

      await reported.promise;

      expect(errors.map((error) => readMessage(error))).toStrictEqual([
        'a commit hook returned a promise; a commit hook runs synchronously',
        'async hook failed',
      ]);
    },
  },

  {
    name: 'it refuses transaction control from work and rolls back the work',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const refusal = await readRejection(
        ctx.store.withWriteTransaction(async (tx) => {
          const tables = demoOwner.toTables(tx);

          await seedItems(tables, { id: 'item-1', label: null });

          await sql`commit`.execute(tables);
        }),
      );

      expect({ message: readMessage(refusal), items: await ctx.readItems() }).toStrictEqual({
        message:
          "the store refuses this statement: transaction control goes through the store's transactions and savepoints",
        items: [],
      });
    },
  },

  {
    name: 'it refuses a pragma write from work and keeps secure delete on',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const refusal = await readRejection(
        ctx.store.withWriteTransaction(async (tx) => {
          await sql`pragma secure_delete = off`.execute(demoOwner.toTables(tx));
        }),
      );

      const secureDelete = await ctx.store.withReadTransaction(async (tx) => {
        const result = await sql`pragma secure_delete`.execute(demoOwner.toTables(tx));

        return result.rows;
      });

      expect({ message: readMessage(refusal), secureDelete }).toStrictEqual({
        message: 'the store refuses this statement: a call may only read a pragma',
        secureDelete: [{ secure_delete: 1 }],
      });
    },
  },

  {
    name: 'it refuses a read transaction that tries to turn writes back on',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const refusal = await readRejection(
        ctx.store.withReadTransaction(async (tx) => {
          await sql`pragma query_only = 0`.execute(demoOwner.toTables(tx));
        }),
      );

      expect(readMessage(refusal)).toBe(
        'the store refuses this statement: a call may only read a pragma',
      );
    },
  },

  {
    name: 'it refuses a precompiled commit from work on every handle and rolls the work back',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const commit = CompiledQuery.raw('commit');

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        const tables = demoOwner.toTables(tx);

        await seedItems(tables, { id: 'item-1', label: null });

        const refusals = await Promise.all([
          readRejection(tables.executeQuery(commit)),
          readRejection(tables.withoutPlugins().executeQuery(commit)),
          readRejection(tables.withSchema('main').executeQuery(commit)),
          readRejection(tables.getExecutor().executeQuery(commit)),
        ]);

        throw new Error(refusals.map((refusal) => readMessage(refusal)).join(' | '));
      });

      const refusal = await readRejection(writing);

      const refused =
        "the store refuses this statement: transaction control goes through the store's transactions and savepoints";

      expect({ message: readMessage(refusal), items: await ctx.readItems() }).toStrictEqual({
        message: [refused, refused, refused, refused].join(' | '),
        items: [],
      });
    },
  },
];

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

function readMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
