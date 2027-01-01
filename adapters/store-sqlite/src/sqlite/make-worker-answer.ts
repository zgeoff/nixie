import type { SQLQueryBindings } from 'bun:sqlite';
import { Database, constants } from 'bun:sqlite';
import type {
  DatabaseOptions,
  WorkerError,
  WorkerQueryResult,
  WorkerRequest,
  WorkerResponse,
} from './types.ts';

interface ConnectionState {
  database: Database | null;
  transactionOpen: boolean;
}

// Answers the requests of one connection, in the order they come.
export function makeWorkerAnswer(): (request: WorkerRequest) => WorkerResponse {
  const state: ConnectionState = { database: null, transactionOpen: false };

  return (request) => {
    try {
      return { id: request.id, ok: true, result: runRequest(state, request) };
    } catch (error) {
      return { id: request.id, ok: false, error: toWorkerError(error) };
    }
  };
}

function runRequest(state: ConnectionState, request: WorkerRequest): WorkerQueryResult {
  if (request.kind === 'open') {
    state.database = startConnection(request.path, request.options);

    return { rows: [] };
  }

  if (request.kind === 'close') {
    state.database?.close();
    state.database = null;

    return { rows: [] };
  }

  if (state.database === null) {
    throw new Error('the database is not open');
  }

  return runTransactionStep(state, state.database, request.sql, request.parameters);
}

const defaultBusyTimeoutMs = 5000;

// busy_timeout comes first, so the statements after it wait for another connection's lock. FULL
// fsyncs every commit, so a claimed outside action survives a power loss.
function startConnection(path: string, options: DatabaseOptions): Database {
  const readonly = options.readonly === true;

  // Reads integers as numbers, so one above 2^53 loses precision. Every ID is a UUID and every time
  // is in milliseconds, so no stored integer comes near it.
  const database = options.fileURLs
    ? new Database(
        path,
        constants.SQLITE_OPEN_URI |
          (readonly ? constants.SQLITE_OPEN_READONLY : constants.SQLITE_OPEN_READWRITE),
      )
    : new Database(path, { readonly, create: !readonly, strict: true });

  const busyTimeoutMs = options.busyTimeoutMs ?? defaultBusyTimeoutMs;

  database.run(`pragma busy_timeout = ${String(busyTimeoutMs)}`);

  if (readonly) {
    return database;
  }

  updateJournalMode(database, Date.now() + busyTimeoutMs);

  database.run('pragma synchronous = full');
  database.run('pragma foreign_keys = on');

  if (options.secureDelete === true) {
    database.run('pragma secure_delete = on');
  }

  return database;
}

const walRetryMs = 5;

// SQLite refuses one of two connections that switch a new file to WAL at once with SQLITE_BUSY,
// without its busy handler, to avoid a deadlock, so the switch retries until the deadline.
function updateJournalMode(database: Database, deadline: number): void {
  try {
    database.run('pragma journal_mode = wal');
  } catch (error) {
    if (!isBusyError(error) || Date.now() >= deadline) {
      throw error;
    }

    Bun.sleepSync(walRetryMs);

    updateJournalMode(database, deadline);
  }
}

function isBusyError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'SQLITE_BUSY';
}

// SQLite can roll a transaction back on its own after an error, and a later statement then
// commits on its own, outside the transaction.
function runTransactionStep(
  state: ConnectionState,
  database: Database,
  sql: string,
  parameters: readonly SQLQueryBindings[],
): WorkerQueryResult {
  if (sql === 'commit' || sql === 'rollback') {
    return runTransactionEnd(state, database, sql);
  }

  if (sql === 'begin immediate') {
    state.transactionOpen = false;

    const result = runQuery(database, sql, parameters);

    state.transactionOpen = true;

    return result;
  }

  if (state.transactionOpen && !database.inTransaction) {
    throw new Error('SQLite rolled the transaction back after an earlier error');
  }

  return runQuery(database, sql, parameters);
}

// A failed commit leaves the flag set, so the rollback the caller sends next is a no-op that keeps
// the commit's error, instead of SQLite's "no transaction is active".
function runTransactionEnd(
  state: ConnectionState,
  database: Database,
  sql: 'commit' | 'rollback',
): WorkerQueryResult {
  const rolledBack = state.transactionOpen && !database.inTransaction;

  if (rolledBack && sql === 'commit') {
    throw new Error(
      'SQLite rolled the transaction back after an earlier error, so nothing committed',
    );
  }

  state.transactionOpen = false;

  if (rolledBack) {
    return { rows: [] };
  }

  return runQuery(database, sql, []);
}

// Whether a text gives rows never changes, so a text known to give none is prepared once, by the run.
const rowlessTexts = new Set<string>();

const maxRowlessTexts = 4096;

// A longer text is prepared each time, so the kept texts stay under 16 MB.
const maxKeptLength = 4096;

function runQuery(
  database: Database,
  sql: string,
  parameters: readonly SQLQueryBindings[],
): WorkerQueryResult {
  if (rowlessTexts.has(sql)) {
    return runRowless(database, sql, parameters);
  }

  const statement = database.prepare(sql);

  try {
    if (statement.columnNames.length > 0) {
      return { rows: statement.all(...parameters) };
    }

    if (sql.length <= maxKeptLength) {
      if (rowlessTexts.size >= maxRowlessTexts) {
        rowlessTexts.clear();
      }

      rowlessTexts.add(sql);
    }

    return runRowless(database, sql, parameters);
  } finally {
    statement.finalize();
  }
}

// Database.run runs every statement in the text, and a prepared statement runs only the first.
function runRowless(
  database: Database,
  sql: string,
  parameters: readonly SQLQueryBindings[],
): WorkerQueryResult {
  const changes = database.run(sql, [...parameters]);

  return { rows: [], changes: changes.changes, lastInsertRowid: changes.lastInsertRowid };
}

function toWorkerError(error: unknown): WorkerError {
  if (error instanceof Error) {
    return { message: error.message, code: 'code' in error ? String(error.code) : undefined };
  }

  return { message: String(error), code: undefined };
}
