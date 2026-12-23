import { isSQLQueryBinding } from '@zgeoff/kysely-bun-sqlite';
import { toRows } from '@zgeoff/std';
import type { DatabaseConnection, Dialect, Driver, QueryResult, TransactionSettings } from 'kysely';
import { CompiledQuery, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler } from 'kysely';
import { DatabaseError } from './database-error.ts';
import { getSqliteWorkerFile } from './get-sqlite-worker-file.ts';
import type { DatabaseOptions, WorkerQueryResult, WorkerRequest, WorkerResponse } from './types.ts';

// Calls onEnded when the worker's thread ends and nobody stopped it.
export function buildSqliteWorkerDialect(
  path: string,
  options: DatabaseOptions = {},
  onEnded: () => void = () => {},
): Dialect {
  return {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => buildDriver(path, options, onEnded),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface SqliteWorker {
  readonly send: (request: DistributiveOmit<WorkerRequest, 'id'>) => Promise<WorkerQueryResult>;
  readonly stop: () => Promise<void>;
}

interface DriverState {
  worker: SqliteWorker | null;
  connection: DatabaseConnection | null;
}

function buildDriver(path: string, options: DatabaseOptions, onEnded: () => void): Driver {
  const state: DriverState = { worker: null, connection: null };

  return {
    // A failed open stops the worker here, because Kysely's destroy skips a driver whose init
    // failed, and a live worker keeps the process running.
    async init() {
      const worker = startSqliteWorker(onEnded);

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

interface PendingRequest {
  readonly resolve: (result: WorkerQueryResult) => void;
  readonly reject: (error: Error) => void;
}

function startSqliteWorker(onEnded: () => void): SqliteWorker {
  const ids = { next: 0 };

  const pending = new Map<number, PendingRequest>();
  const worker = new Worker(new URL(getSqliteWorkerFile(), import.meta.url).href);

  worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const request = pending.get(event.data.id);

    pending.delete(event.data.id);

    applyResponse(request, event.data);
  });

  // Whether someone asked for the stop, and whether the thread has gone.
  const life = { isStopping: false, isStopped: false };

  // Every request under way fails, and every later one fails at once.
  const end = (error: Error): void => {
    life.isStopped = true;

    worker.terminate();

    for (const request of pending.values()) {
      request.reject(error);
    }

    pending.clear();
  };

  // A crashed worker answers nothing more, and the close that its end brings finds it stopped.
  const endAlone = (error: Error): void => {
    if (life.isStopped) {
      return;
    }

    end(error);

    if (!life.isStopping) {
      onEnded();
    }
  };

  worker.addEventListener('error', (event: ErrorEvent) => {
    endAlone(new Error(`the SQLite worker failed: ${event.message}`));
  });

  worker.addEventListener('close', () => {
    endAlone(new Error('the SQLite worker ended'));
  });

  return {
    send(request) {
      // a terminated worker answers nothing, so a request it can't take fails at once
      if (life.isStopped) {
        return Promise.reject(new Error('the SQLite worker has stopped'));
      }

      const id = ids.next;
      const promise = Promise.withResolvers<WorkerQueryResult>();

      ids.next += 1;

      pending.set(id, promise);

      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a Worker takes no origin
      worker.postMessage({ ...request, id });

      return promise.promise;
    },

    // Terminates the worker even when its close fails, so a broken worker never keeps the process
    // alive.
    async stop() {
      life.isStopping = true;

      try {
        await this.send({ kind: 'close' });
      } finally {
        end(new Error('the SQLite worker has stopped'));
      }
    },
  };
}

function applyResponse(request: PendingRequest | undefined, response: WorkerResponse): void {
  if (request === undefined) {
    return;
  }

  if (response.ok) {
    request.resolve(response.result);
  } else {
    request.reject(new DatabaseError(response.error.message, response.error.code));
  }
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
