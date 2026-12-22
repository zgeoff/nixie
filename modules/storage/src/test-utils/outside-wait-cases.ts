import { expect, onTestFinished } from 'bun:test';
import { OutsideWaitError } from '../outside-wait-error.ts';
import type { WriteTransaction } from '../types.ts';
import { demoOwner, seedItems } from './demo-owner.ts';
import { readRejection } from './read-rejection.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

// The cases for work that waits outside the database while it holds the one writer, and for work
// that runs on after its transaction ended.
export const outsideWaitCases: readonly StoreCase[] = [
  {
    name: 'it rolls back work that waits on a timer, and throws OutsideWaitError naming the write',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });
        await waitOnTimer();
      });

      const refusal = await readRejection(writing);
      const items = await ctx.readItems();

      expect({ refusal, items }).toStrictEqual({
        refusal: expect.objectContaining({
          name: 'OutsideWaitError',
          message: expect.stringContaining('the work of a write transaction waited'),
        }),
        items: [],
      });
    },
  },

  {
    name: 'it rolls back work that waits for the next turn of the event loop',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      });

      const refusal = await readRejection(writing);
      const items = await ctx.readItems();

      expect({ refusal, items }).toStrictEqual({
        refusal: expect.any(OutsideWaitError),
        items: [],
      });
    },
  },

  {
    name: 'it rolls back the whole write, and runs none of its hooks, when a savepoint waits on a timer',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const ran: string[] = [];

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

        tx.queueCommitHook(() => {
          ran.push('outer hook');
        });

        await tx.withSavepoint(async (inner) => {
          await seedItems(demoOwner.toTables(inner), { id: 'item-2', label: 'teapot' });
          await waitOnTimer();
        });
      });

      const refusal = await readRejection(writing);
      const items = await ctx.readItems();

      expect({ refusal, items, ran }).toStrictEqual({
        refusal: expect.any(OutsideWaitError),
        items: [],
        ran: [],
      });
    },
  },

  {
    name: 'it frees the writer at once from work whose wait never settles',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const stalled = ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

        await new Promise(() => {});
      });

      const refusal = await readRejection(stalled);

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-2', label: 'teapot' });
      });

      const items = await ctx.readItems();

      expect({ refusal, items }).toStrictEqual({
        refusal: expect.any(OutsideWaitError),
        items: [{ id: 'item-2', label: 'teapot' }],
      });
    },
  },

  {
    name: 'it aborts the signal of every handle, with the OutsideWaitError, when work waits',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const signals: AbortSignal[] = [];

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        signals.push(tx.signal);

        await tx.withSavepoint(async (inner) => {
          signals.push(inner.signal);

          await new Promise(() => {});
        });
      });

      const refusal = await readRejection(writing);

      expect(signals.map((signal): unknown => signal.reason)).toStrictEqual([refusal, refusal]);
    },
  },

  {
    name: 'it refuses each statement abandoned work runs just after its wait is seen, so none lands',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const late = Promise.withResolvers<unknown[]>();

      const writing = ctx.store.withWriteTransaction(async (tx) => {
        await tx.withSavepoint(async (inner) => {
          await seedItems(demoOwner.toTables(inner), { id: 'item-1', label: 'kettle' });

          // Wakes on the turn the wait is seen, before a worker has finished the rollback.
          await new Promise((resolve) => {
            setImmediate(resolve);
          });

          const throughSavepoint = seedItems(demoOwner.toTables(inner), {
            id: 'item-2',
            label: 'cup',
          });

          const throughRoot = seedItems(demoOwner.toTables(tx), { id: 'item-3', label: 'saucer' });

          const outcomes = await Promise.all([
            readOutcome(throughSavepoint),
            readOutcome(throughRoot),
          ]);

          late.resolve(outcomes);
        });
      });

      const refusal = await readRejection(writing);
      const outcomes = await late.promise;
      const items = await ctx.readItems();

      expect({ refusal, outcomes, items }).toStrictEqual({
        refusal: expect.any(OutsideWaitError),
        outcomes: [expect.any(Error), expect.any(Error)],
        items: [],
      });
    },
  },

  {
    name: 'it refuses a statement, a savepoint and a hook from abandoned work that wakes in the next write',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const wake = Promise.withResolvers<undefined>();
      const late = Promise.withResolvers<unknown[]>();
      const ran: string[] = [];

      const abandoned = ctx.store.withWriteTransaction(async (tx) => {
        await tx.withSavepoint(async (inner) => {
          await wake.promise;

          const statement = await readOutcome(
            seedItems(demoOwner.toTables(tx), { id: 'item-late', label: 'cup' }),
          );

          const savepoint = await readOutcome(tx.withSavepoint(() => Promise.resolve()));

          const hook = await readOutcome(
            queueLateHook(inner, () => {
              ran.push('late hook');
            }),
          );

          late.resolve([statement, savepoint, hook]);
        });
      });

      const refusal = await readRejection(abandoned);

      await ctx.store.withWriteTransaction(async (tx) => {
        await seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

        wake.resolve(undefined);

        await late.promise;
        await seedItems(demoOwner.toTables(tx), { id: 'item-2', label: 'teapot' });
      });

      const outcomes = await late.promise;
      const items = await ctx.readItems();

      expect({ refusal, outcomes, items, ran }).toStrictEqual({
        refusal: expect.any(OutsideWaitError),
        outcomes: [
          expect.any(Error),
          expect.objectContaining({ message: 'this transaction has ended' }),
          expect.objectContaining({ message: 'this transaction has ended' }),
        ],
        items: [
          { id: 'item-1', label: 'kettle' },
          { id: 'item-2', label: 'teapot' },
        ],
        ran: [],
      });
    },
  },

  {
    name: 'it refuses a write that a read handle runs just after the read returns, so none lands',
    run: async (openStore) => {
      const ctx = await setupTest(openStore);

      const late = Promise.withResolvers<unknown>();

      await ctx.store.withReadTransaction((tx) => {
        // Runs while the store ends the read, after it has switched writes back on.
        setImmediate(() => {
          const writing = seedItems(demoOwner.toTables(tx), { id: 'item-1', label: 'kettle' });

          late.resolve(readOutcome(writing));
        });

        return Promise.resolve();
      });

      const outcome = await late.promise;
      const items = await ctx.readItems();

      expect({ outcome, items }).toStrictEqual({ outcome: expect.any(Error), items: [] });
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

// Long enough that a slow machine never ends the wait before the store looks for one.
function waitOnTimer(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 60_000);

    onTestFinished(() => {
      clearTimeout(timer);
    });
  });
}

// What a promise from abandoned work settled with: its error, or 'ran'.
async function readOutcome(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;

    return 'ran';
  } catch (error) {
    return error;
  }
}

function queueLateHook(tx: WriteTransaction, hook: () => void): Promise<void> {
  return new Promise((resolve) => {
    tx.queueCommitHook(hook);

    resolve();
  });
}
