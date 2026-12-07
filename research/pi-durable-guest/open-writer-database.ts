import type { SqliteDatabase, SqliteExecutor, SqliteValue } from '@earendil-works/chord/sqlite';
import { CompiledQuery, type Transaction } from '../../modules/log/node_modules/kysely';
import { withWriteTransaction } from '../../modules/log/src/record/with-write-transaction.ts';
import type { Writer } from '../../modules/log/src/types.ts';

export interface WriterDatabaseOptions {
  // runs inside each of the library's transactions before it commits, with nixie's own
  // transaction, so a host can write its records beside the library's rows
  readonly beforeCommit?: (tx: Transaction<unknown>) => Promise<void>;
}

// The database facade the storage library asks for, over nixie's writer. Every call runs through
// `withWriteTransaction`, so the library's tables live in `nixie.db` and take the writer's epoch
// check like any other write.
export function openWriterDatabase(writer: Writer, options: WriterDatabaseOptions = {}): SqliteDatabase {
  let tail: Promise<unknown> = Promise.resolve();

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation, operation);
    tail = result.catch(() => undefined);

    return result;
  }

  function once<T>(operation: (executor: SqliteExecutor) => Promise<T>): Promise<T> {
    return enqueue(() => withWriteTransaction(writer, (tx) => operation(buildExecutor(tx))));
  }

  return {
    exec: (sql) => once((executor) => executor.exec(sql)),
    run: (sql, ...params) => once((executor) => executor.run(sql, ...params)),
    runCounted: (sql, ...params) => once((executor) => executor.runCounted(sql, ...params)),
    get: (sql, ...params) => once((executor) => executor.get(sql, ...params)),
    all: (sql, ...params) => once((executor) => executor.all(sql, ...params)),
    transaction: (callback) =>
      enqueue(() =>
        withWriteTransaction(writer, async (tx) => {
          const value = await callback(buildExecutor(tx));
          await options.beforeCommit?.(tx);

          return value;
        }),
      ),
    close: () => enqueue(async () => undefined),
  };
}

function buildExecutor(tx: Transaction<unknown>): SqliteExecutor {
  async function query(sql: string, params: readonly SqliteValue[]) {
    return tx.executeQuery(CompiledQuery.raw(sql, [...params]));
  }

  return {
    async exec(sql: string): Promise<void> {
      await query(sql, []);
    },
    async run(sql: string, ...params: SqliteValue[]): Promise<void> {
      await query(sql, params);
    },
    async runCounted(sql: string, ...params: SqliteValue[]): Promise<number> {
      const result = await query(sql, params);

      return Number(result.numAffectedRows ?? 0n);
    },
    async get<T extends object>(sql: string, ...params: SqliteValue[]): Promise<T | undefined> {
      const result = await query(sql, params);

      return result.rows[0] as T | undefined;
    },
    async all<T extends object>(sql: string, ...params: SqliteValue[]): Promise<T[]> {
      const result = await query(sql, params);

      return result.rows as T[];
    },
  };
}
