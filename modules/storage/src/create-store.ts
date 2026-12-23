import { AsyncLocalStorage } from 'node:async_hooks';
import type { ConnectionProvider, DatabaseConnection, Dialect, Kysely, RawBuilder } from 'kysely';
import { SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, Transaction, sql } from 'kysely';
import { transactionBrand } from './constants.ts';
import { readCopyMark } from './copy/read-copy-mark.ts';
import { removeCopyMark } from './copy/remove-copy-mark.ts';
import { writeCopy } from './copy/write-copy.ts';
import { writeFirstLine } from './copy/write-first-line.ts';
import { readLineID } from './lines/read-line-id.ts';
import { parseStatementText } from './migrations/parse-statement-text.ts';
import { pickStatementRefusal } from './migrations/pick-statement-refusal.ts';
import { readMigrations } from './migrations/read-migrations.ts';
import { runMigrations } from './migrations/run-migrations.ts';
import { NestedTransactionError } from './nested-transaction-error.ts';
import { readRowNumber } from './rows/read-row-number.ts';
import { runStatement } from './statement/run-statement.ts';
import type { Frame } from './transaction-states.ts';
import { transactionStates } from './transaction-states.ts';
import type {
  ReadTransaction,
  SavepointOptions,
  Store,
  StoreEngine,
  WriteTransaction,
} from './types.ts';
import {
  countStream,
  createWatch,
  endWatch,
  ensureLive,
  runCounted,
  watchWork,
} from './watch-work.ts';
import type { Watch } from './watch-work.ts';

// The scope of one transaction's work, seen by every call in its async chain.
interface Scope {
  isActive: boolean;
}

interface Life {
  isClosed: boolean;
  closing: Promise<void> | undefined;
  savepoints: number;

  // The copies under way, which read the store's file beside its own connection.
  readonly copies: Set<Promise<unknown>>;
}

// The one writer. Kysely's SQLite adapter reports a single connection, so Kysely holds a lock from
// each acquire to its release. The store holds it across a transaction and its commit hooks, so
// transactions run one at a time and hooks run in commit order, before the next transaction.
export function createStore(engine: StoreEngine): Store {
  const scopes = new AsyncLocalStorage<Scope>();

  const life: Life = { isClosed: false, closing: undefined, savepoints: 0, copies: new Set() };
  const isInTransaction = (): boolean => scopes.getStore()?.isActive === true;

  const runInTurn = async <T>(work: (db: Kysely<unknown>) => Promise<T>): Promise<T> => {
    if (isInTransaction()) {
      throw new NestedTransactionError();
    }

    ensureOpen(life);

    const result = await engine.db.connection().execute((db) => {
      ensureOpen(life);

      return work(db);
    });

    return result;
  };

  const runScoped = async <T>(work: () => Promise<T>): Promise<T> => {
    const scope: Scope = { isActive: true };

    try {
      return await scopes.run(scope, work);
    } finally {
      scope.isActive = false;
    }
  };

  const buildWriteTransaction = (
    transaction: Transaction<unknown>,
    frame: Frame,
    watch: Watch,
  ): WriteTransaction => {
    const tx: WriteTransaction = {
      [transactionBrand]: 'write',
      withSavepoint: async (work, options: SavepointOptions = {}) => {
        ensureFrameWritable(frame, watch);

        if (options.joins === true && frame.cover !== null) {
          return runJoined(frame.cover, () => work(tx));
        }

        life.savepoints += 1;

        const name = sql.id(`storage_savepoint_${String(life.savepoints)}`);

        // SQLite can end the transaction by itself, and then each of these fails as the store does.
        const runControl = (statement: RawBuilder<unknown>) =>
          runStatement(() => runCounted(watch, () => statement.execute(transaction)));

        const inner: Frame = {
          hooks: [],
          isEnded: false,
          hasOpenSavepoint: false,
          cover: options.covers === true ? { failure: null } : null,
        };

        // Set before the first await, so a second savepoint started beside this one is refused.
        frame.hasOpenSavepoint = true;

        try {
          await runControl(sql`savepoint ${name}`);
        } catch (error) {
          frame.hasOpenSavepoint = false;
          throw error;
        }

        try {
          const result = await runCovered(inner, () =>
            work(buildWriteTransaction(transaction, inner, watch)),
          );

          await runControl(sql`release ${name}`);

          frame.hooks.push(...inner.hooks);

          return result;
        } catch (error) {
          await runControl(sql`rollback to ${name}`);
          await runControl(sql`release ${name}`);

          throw error;
        } finally {
          inner.isEnded = true;
          frame.hasOpenSavepoint = false;
        }
      },
      queueCommitHook: (hook) => {
        ensureFrameWritable(frame, watch);

        frame.hooks.push(hook);
      },
      signal: watch.aborts.signal,
    };

    transactionStates.set(tx, { transaction: guardTransaction(transaction, watch), frame });

    return tx;
  };

  const reportRejection = async (pending: Promise<unknown>): Promise<void> => {
    try {
      await pending;
    } catch (error) {
      engine.onCommitHookError(error);
    }
  };

  const runCommitHooks = (hooks: readonly (() => unknown)[]): void => {
    for (const hook of hooks) {
      try {
        const returned = hook();

        if (returned instanceof Promise) {
          engine.onCommitHookError(
            new Error('a commit hook returned a promise; a commit hook runs synchronously'),
          );

          // Reported, never left unhandled, so a hook's late failure can't end the process.
          void reportRejection(returned);
        }
      } catch (error) {
        engine.onCommitHookError(error);
      }
    }
  };

  return {
    withWriteTransaction: (work) =>
      runInTurn(async (db) => {
        // The transaction covers its joined writes: one that fails rolls the whole write back.
        const frame: Frame = {
          hooks: [],
          isEnded: false,
          hasOpenSavepoint: false,
          cover: { failure: null },
        };

        const watch = createWatch(true);

        try {
          const result = await runScoped(() =>
            db
              .transaction()
              .execute((transaction) =>
                watchWork(watch, () =>
                  runCovered(frame, () => work(buildWriteTransaction(transaction, frame, watch))),
                ),
              ),
          );

          frame.isEnded = true;

          runCommitHooks(frame.hooks);

          return result;
        } finally {
          frame.isEnded = true;
        }
      }),

    // query_only makes the engine refuse every write, on any dialect.
    withReadTransaction: (work) =>
      runInTurn((db) =>
        runScoped(() =>
          db.transaction().execute(async (transaction) => {
            const tx: ReadTransaction = { [transactionBrand]: 'read' };
            const watch = createWatch(false);

            transactionStates.set(tx, { transaction: guardTransaction(transaction, watch) });

            await sql`pragma query_only = 1`.execute(transaction);

            try {
              return await work(tx);
            } finally {
              endWatch(watch);

              await sql`pragma query_only = 0`.execute(transaction);
            }
          }),
        ),
      ),

    isInTransaction,

    readMigrations: (owners) => runInTurn((db) => readMigrations(db, owners)),
    runMigrations: (owners, atMs) =>
      runInTurn((db) => runScoped(() => runMigrations(db, owners, atMs))),

    scrub: () => runInTurn((db) => runScrub(db)),
    writeCopy: async (request) => {
      await runInTurn((db) => writeFirstLine(db, request.lineID));

      const copying = writeCopy(engine, request);

      life.copies.add(copying);

      try {
        return await copying;
      } finally {
        life.copies.delete(copying);
      }
    },
    readCopyMark: () => runInTurn((db) => readCopyMark(db)),
    removeCopyMark: () => runInTurn((db) => removeCopyMark(db)),
    readLineID: () => runInTurn((db) => readLineID(db)),

    close: () => {
      if (isInTransaction()) {
        return Promise.reject(new Error('the store cannot close inside a transaction'));
      }

      life.closing ??= closeStore(engine.db, life);

      return life.closing;
    },
  };
}

function ensureOpen(life: Life): void {
  if (life.isClosed) {
    throw new Error('the store is closed');
  }
}

// A savepoint's rollback undoes every write made while it is open, through any handle, so a second
// savepoint or a hook queued beside it would escape that rollback or be lost with it.
function ensureFrameWritable(frame: Frame, watch: Watch): void {
  ensureLive(watch);

  if (frame.isEnded) {
    throw new Error('this transaction has ended');
  }

  if (frame.hasOpenSavepoint) {
    throw new Error(
      'a savepoint is open on this transaction; use the handle that savepoint gave you',
    );
  }
}

async function runJoined<T>(
  cover: NonNullable<Frame['cover']>,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    cover.failure ??= { error };
    throw error;
  }
}

// A joined write that failed wrote part of itself with no savepoint to undo it, so the covering
// frame throws its error once work ends, even when work caught it.
async function runCovered<T>(frame: Frame, work: () => Promise<T>): Promise<T> {
  const result = await work();

  if (frame.cover !== null && frame.cover.failure !== null) {
    throw frame.cover.failure.error;
  }

  return result;
}

// A Transaction never reaches its driver: it refuses transaction(), connection() and destroy().
// The dialect serves only introspection.
const guardedDialect: Dialect = {
  createAdapter: () => new SqliteAdapter(),
  createDriver: () => ({
    init: refuseDriverCall,
    acquireConnection: refuseDriverCall,
    beginTransaction: refuseDriverCall,
    commitTransaction: refuseDriverCall,
    rollbackTransaction: refuseDriverCall,
    releaseConnection: refuseDriverCall,
    destroy: refuseDriverCall,
  }),
  createIntrospector: (db) => new SqliteIntrospector(db),
  createQueryCompiler: () => new SqliteQueryCompiler(),
};

// Work gets a transaction whose every statement, built, raw or precompiled, is checked on the
// connection, so work can't end a transaction early or switch off secure delete. The store's own
// savepoints and pragmas run on the unguarded transaction.
function guardTransaction(transaction: Transaction<unknown>, watch: Watch): Transaction<unknown> {
  const executor = transaction.getExecutor();

  const provider: ConnectionProvider = {
    provideConnection: (consumer) =>
      executor.provideConnection((connection) => consumer(guardConnection(connection, watch))),
  };

  return new Transaction<unknown>({
    config: { dialect: guardedDialect },
    dialect: guardedDialect,
    driver: guardedDialect.createDriver(),
    executor: executor.withConnectionProvider(provider),
  });
}

// Each statement counts as in flight until it settles, so the watch can tell a statement's wait
// from a wait on something else, and is refused once its transaction has ended, whichever handle
// runs it, so late work can never run inside the next transaction on the shared connection.
function guardConnection(connection: DatabaseConnection, watch: Watch): DatabaseConnection {
  return {
    executeQuery: (compiledQuery) => {
      ensureStatementAllowed(compiledQuery.sql);

      return runStatement(() => runCounted(watch, () => connection.executeQuery(compiledQuery)));
    },
    streamQuery: (compiledQuery, chunkSize) => {
      ensureStatementAllowed(compiledQuery.sql);

      return countStream(watch, connection.streamQuery(compiledQuery, chunkSize));
    },
  };
}

function ensureStatementAllowed(text: string): void {
  const refusal = pickStatementRefusal(parseStatementText(text));

  if (refusal !== undefined) {
    throw new Error(`the store refuses this statement: ${refusal}`);
  }
}

function refuseDriverCall(): Promise<never> {
  return Promise.reject(new Error('work runs inside the store transaction it was given'));
}

// A checkpoint waits on readers through the busy timeout and would hold the store. A reader that
// is still busy fails scrub at once, so the caller can retry.
async function runScrub(db: Kysely<unknown>): Promise<void> {
  const timeout = await sql`pragma busy_timeout`.execute(db);

  const timeoutMs = readRowNumber(timeout.rows[0], 'timeout') ?? 0;

  await sql`pragma busy_timeout = 0`.execute(db);

  let checkpoint;

  try {
    checkpoint = await sql`pragma wal_checkpoint(TRUNCATE)`.execute(db);
  } finally {
    await sql`pragma busy_timeout = ${sql.raw(String(timeoutMs))}`.execute(db);
  }

  if (readRowNumber(checkpoint.rows[0], 'busy') !== 0) {
    throw new Error(
      'a reader kept the write-ahead log from being cleared; scrub again once it finishes',
    );
  }
}

// Waits for the turn that holds the store and for each copy, so none is cut off, then stops the
// engine.
async function closeStore(db: Kysely<unknown>, life: Life): Promise<void> {
  await db.connection().execute(() => {
    life.isClosed = true;

    return Promise.resolve();
  });

  await Promise.allSettled(life.copies);
  await db.destroy();
}
