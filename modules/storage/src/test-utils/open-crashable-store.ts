import type { Database } from 'bun:sqlite';
import { buildSQLiteDialect } from '@zgeoff/kysely-bun-sqlite';
import { Kysely, sql } from 'kysely';
import type { CompiledQuery, DatabaseConnection, Dialect, QueryResult } from 'kysely';
import { createStore } from '../create-store.ts';
import { transactionStates } from '../transaction-states.ts';
import type { Store, WriteTransaction } from '../types.ts';

interface CrashableStoreOptions {
  readonly onCommitHookError: (error: unknown) => void;
  readonly onStatement: (statement: CompiledQuery) => void;
}

interface CrashableStore {
  readonly store: Store;

  // Cuts the store off before it returns: a transaction in flight rolls back, no commit hook runs,
  // and no call of the store ever settles. The database stays open for its opener to copy.
  readonly crash: () => void;
}

interface CrashState {
  hasCrashed: boolean;
  readonly onStatement: CrashableStoreOptions['onStatement'];

  // The write that began last, whose commit hooks may still be running.
  write: WriteTransaction | null;
}

// Leaves what killing a process leaves. An error would run the failure paths of the code that
// called the store, which a killed process never does.
export function openCrashableStore(
  database: Database,
  options: CrashableStoreOptions,
): CrashableStore {
  const state: CrashState = { hasCrashed: false, write: null, onStatement: options.onStatement };
  const dialect = buildCrashableDialect(buildSQLiteDialect(database), state);

  const store = createStore({
    db: new Kysely<unknown>({ dialect }),
    onCommitHookError: options.onCommitHookError,
    openReader: refuseCopy,
    openScratch: refuseCopy,
  });

  const answer = async <T>(run: () => Promise<T>): Promise<T> => {
    if (state.hasCrashed) {
      return waitForever();
    }

    const [ended] = await Promise.allSettled([run()]);

    if (state.hasCrashed) {
      return waitForever();
    }

    if (ended.status === 'rejected') {
      throw ended.reason;
    }

    return ended.value;
  };

  return {
    store: {
      withWriteTransaction: (work) =>
        answer(() =>
          store.withWriteTransaction((tx) => {
            state.write = tx;

            // the crash can land between the begin and this call, and a killed process runs neither
            return state.hasCrashed ? waitForever() : work(tx);
          }),
        ),
      withReadTransaction: (work) =>
        answer(() =>
          store.withReadTransaction((tx) => (state.hasCrashed ? waitForever() : work(tx))),
        ),
      isInTransaction: store.isInTransaction,
      readMigrations: (owners) => answer(() => store.readMigrations(owners)),
      runMigrations: (owners, atMs) => answer(() => store.runMigrations(owners, atMs)),
      scrub: () => answer(() => store.scrub()),
      writeCopy: (request) => answer(() => store.writeCopy(request)),
      readCopyMark: () => answer(() => store.readCopyMark()),
      removeCopyMark: () => answer(() => store.removeCopyMark()),
      close: () => answer(() => store.close()),
    },
    crash: () => {
      if (state.hasCrashed) {
        throw new Error('this store has crashed; use the store that its crash returned');
      }

      state.hasCrashed = true;

      if (database.inTransaction) {
        database.run('rollback');
      }

      if (state.write !== null) {
        silenceWrite(state.write);
      }
    },
  };
}

// Every statement, begin and commit included, runs on the connection the driver hands out, so
// after a crash none reaches the database.
function buildCrashableDialect(dialect: Dialect, state: CrashState): Dialect {
  return {
    ...dialect,
    createDriver: () => {
      const driver = dialect.createDriver();

      return {
        init: () => driver.init(),
        acquireConnection: async () => {
          const connection = await driver.acquireConnection();

          return buildCrashableConnection(connection, state);
        },
        beginTransaction: (connection, settings) => driver.beginTransaction(connection, settings),
        commitTransaction: (connection) => driver.commitTransaction(connection),
        rollbackTransaction: (connection) => driver.rollbackTransaction(connection),
        releaseConnection: (connection) => driver.releaseConnection(connection),
        destroy: () => driver.destroy(),
      };
    },
  };
}

function buildCrashableConnection(
  connection: DatabaseConnection,
  state: CrashState,
): DatabaseConnection {
  return {
    // Record at the connection so tests need no query timings or log events.
    async executeQuery<R>(compiledQuery: CompiledQuery) {
      if (state.hasCrashed) {
        return waitForever<QueryResult<R>>();
      }

      try {
        return await connection.executeQuery<R>(compiledQuery);
      } finally {
        state.onStatement(compiledQuery);
      }
    },
    async *streamQuery<R>(compiledQuery: CompiledQuery, chunkSize: number) {
      try {
        yield* connection.streamQuery<R>(compiledQuery, chunkSize);
      } finally {
        state.onStatement(compiledQuery);
      }
    },
  };
}

function waitForever<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

function refuseCopy(): never {
  throw new Error('a store in memory has no file to copy');
}

// Drops the hooks still to run, and leaves one statement in flight for good, so the store never
// sees the write wait outside the database, which would abort its signal.
function silenceWrite(tx: WriteTransaction): void {
  const held = transactionStates.get(tx);

  if (held === undefined) {
    return;
  }

  held.frame?.hooks.splice(0);

  // Rejects when the write has already ended, and then there is nothing to hold.
  void Promise.allSettled([sql`select 1`.execute(held.transaction)]);
}
