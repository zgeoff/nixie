import { isSQLQueryBinding } from '@zgeoff/kysely-bun-sqlite';
import { toRows } from '@zgeoff/std';
import type { DatabaseConnection, Dialect, Driver, QueryResult, TransactionSettings } from 'kysely';
import { CompiledQuery, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler } from 'kysely';
import type { DatabaseOptions, SqliteWorker, WorkerQueryResult, WorkerRequest } from './types.ts';

// The dialect of one connection, which the worker that startWorker starts holds.
export function buildSqliteDialect(
  path: string,
  options: DatabaseOptions,
  startWorker: () => SqliteWorker,
): Dialect {
  return {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => buildDriver(path, options, startWorker),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  };
}

interface DriverState {
  worker: SqliteWorker | null;
  connection: DatabaseConnection | null;
}

function buildDriver(
  path: string,
  options: DatabaseOptions,
  startWorker: () => SqliteWorker,
): Driver {
  const state: DriverState = { worker: null, connection: null };

  return {
    // A failed open stops the worker here, because Kysely's destroy skips a driver whose init
    // failed, and a live worker keeps the process running.
    async init() {
      const worker = startWorker();

      try {
        await worker.send({ kind: 'open', path, options });
      } catch (error) {
        await worker.stop();

        throw error;
      }

      state.worker = worker;
      state.connection = buildConnection(worker);
    },
    acquireConnection() {
      if (state.connection === null) {
        return Promise.reject(new Error('the SQLite worker dialect is not initialised'));
      }

      return Promise.resolve(state.connection);
    },
    beginTransaction: runBegin,
    commitTransaction: (connection) => runStatement(connection, 'commit'),
    rollbackTransaction: (connection) => runStatement(connection, 'rollback'),
    releaseConnection: () => Promise.resolve(),
    async destroy() {
      await state.worker?.stop();

      state.worker = null;
      state.connection = null;
    },
  };
}

function buildConnection(worker: SqliteWorker): DatabaseConnection {
  return {
    async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
      const result = await worker.send({
        kind: 'query',
        sql: compiledQuery.sql,
        parameters: toWorkerParameters(compiledQuery.parameters),
      });

      return buildQueryResult<R>(result);
    },

    async *streamQuery<R>(compiledQuery: CompiledQuery): AsyncIterableIterator<QueryResult<R>> {
      yield await this.executeQuery<R>(compiledQuery);
    },
  };
}

type WorkerParameters = Extract<WorkerRequest, { kind: 'query' }>['parameters'];

// bun:sqlite binds a value it does not support, such as a Date or undefined, as NULL without an
// error, so such a parameter throws before the worker sees it.
function toWorkerParameters(parameters: readonly unknown[]): WorkerParameters {
  return parameters.map((parameter) => {
    if (!isSQLQueryBinding(parameter)) {
      const kind = Object.prototype.toString.call(parameter).slice('[object '.length, -1);

      throw new TypeError(`bun:sqlite cannot bind a parameter of type ${kind}`);
    }

    return parameter;
  });
}

function buildQueryResult<R>(result: WorkerQueryResult): QueryResult<R> {
  return {
    rows: toRows<R>(result.rows),
    ...(result.changes === undefined ? {} : { numAffectedRows: BigInt(result.changes) }),
    ...(result.lastInsertRowid === undefined ? {} : { insertId: BigInt(result.lastInsertRowid) }),
  };
}

// SQLite cannot upgrade a plain BEGIN's read snapshot to a write once another process has
// committed, so every transaction takes the write lock as it opens.
async function runBegin(
  connection: DatabaseConnection,
  settings: TransactionSettings,
): Promise<void> {
  if (settings.isolationLevel !== undefined || settings.accessMode !== undefined) {
    throw new Error('SQLite transactions take no isolation level or access mode');
  }

  await runStatement(connection, 'begin immediate');
}

async function runStatement(connection: DatabaseConnection, statement: string): Promise<void> {
  await connection.executeQuery(CompiledQuery.raw(statement));
}
