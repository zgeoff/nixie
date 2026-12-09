import { Database } from 'bun:sqlite';
import type { SqliteDatabase, SqliteExecutor, SqliteValue } from '@earendil-works/chord/sqlite';

export interface BunSqliteOptions {
  // runs inside each transaction after its callback and before COMMIT, so the host's own rows land
  // in the same transaction as the library's
  readonly beforeCommit?: (transaction: SqliteExecutor) => Promise<void>;
}

// The asynchronous database facade the storage library asks for, over `bun:sqlite`. One queue holds
// every operation, so a transaction's statements never interleave with another caller's.
export function openBunSqliteDatabase(path: string, options: BunSqliteOptions = {}): SqliteDatabase {
  const db = new Database(path, { create: true });
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');

  let tail: Promise<unknown> = Promise.resolve();

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation, operation);
    tail = result.catch(() => undefined);

    return result;
  }

  const direct = buildExecutor(db, () => true);

  return {
    exec: (sql) => enqueue(() => direct.exec(sql)),
    run: (sql, ...params) => enqueue(() => direct.run(sql, ...params)),
    runCounted: (sql, ...params) => enqueue(() => direct.runCounted(sql, ...params)),
    get: (sql, ...params) => enqueue(() => direct.get(sql, ...params)),
    all: (sql, ...params) => enqueue(() => direct.all(sql, ...params)),
    transaction: (callback) =>
      enqueue(async () => {
        let isOpen = true;
        const handle = buildExecutor(db, () => isOpen);
        db.exec('BEGIN IMMEDIATE');

        try {
          const value = await callback(handle);
          await options.beforeCommit?.(handle);
          isOpen = false;
          db.exec('COMMIT');

          return value;
        } catch (error) {
          isOpen = false;

          try {
            if (db.inTransaction) {
              db.exec('ROLLBACK');
            }
          } catch (rollbackError) {
            throw new AggregateError([error, rollbackError], 'the rollback failed');
          }

          throw error;
        }
      }),
    close: () =>
      enqueue(async () => {
        db.close();
      }),
  };
}

function buildExecutor(db: Database, isOpen: () => boolean): SqliteExecutor {
  function assertOpen(): void {
    if (!isOpen()) {
      throw new Error('the transaction handle has expired');
    }
  }

  return {
    async exec(sql: string): Promise<void> {
      assertOpen();
      db.exec(sql);
    },
    async run(sql: string, ...params: SqliteValue[]): Promise<void> {
      assertOpen();
      db.query(sql).run(...params);
    },
    async runCounted(sql: string, ...params: SqliteValue[]): Promise<number> {
      assertOpen();

      return db.query(sql).run(...params).changes;
    },
    async get<T extends object>(sql: string, ...params: SqliteValue[]): Promise<T | undefined> {
      assertOpen();

      return db.query<T, SqliteValue[]>(sql).get(...params) ?? undefined;
    },
    async all<T extends object>(sql: string, ...params: SqliteValue[]): Promise<T[]> {
      assertOpen();

      return db.query<T, SqliteValue[]>(sql).all(...params);
    },
  };
}
