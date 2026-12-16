import { Database } from 'bun:sqlite';
import { lstatSync, realpathSync, statSync, statfsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { CatalogEntry, Sql, SqlRow, SqlValue, Store } from '@heynixie/storage';
import { parseStatementText } from './parse-statement-text.ts';
import { pickNetworkFilesystem } from './pick-network-filesystem.ts';
import { pickStatementRefusal } from './pick-statement-refusal.ts';

export type OpenStore =
  | { readonly kind: 'opened'; readonly store: Store }
  | { readonly kind: 'locked'; readonly path: string }
  | { readonly kind: 'hard-linked'; readonly path: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly reason: string };

// The writer lock is a transaction held open on a sidecar file beside the file's real path, so a
// symlink or another spelling of the path meets the same lock. The lock ends when the holder dies
// or drops the store, because bun:sqlite closes a connection that nothing references.
export function openSqliteStore(path: string): OpenStore {
  if (path === '' || path === ':memory:' || path.startsWith('file:')) {
    return { kind: 'unreadable', path, reason: 'the store needs a plain path to a file on disk' };
  }

  const resolved = resolveStorePath(path);

  if (resolved.kind === 'unreadable') {
    return resolved;
  }

  const network = pickNetworkFilesystem(statfsSync(dirname(resolved.realPath)).type);

  if (network !== undefined) {
    return {
      kind: 'unreadable',
      path,
      reason: `the store's folder is on a network filesystem (${network}), where the writer lock can't keep a second host from writing; put the store on a local disk`,
    };
  }

  const lock = openWriterLock(path, resolved.realPath);

  if (lock.kind === 'locked') {
    return { kind: 'locked', path };
  }

  if (lock.kind === 'failed') {
    return lock.result;
  }

  // A second hard link is a second name for the same file whose lock file would differ.
  if (readLinkCount(resolved.realPath) > 1) {
    lock.release();

    return { kind: 'hard-linked', path };
  }

  const opened = openDatabase(path, resolved.realPath);

  if (opened.kind === 'unreadable') {
    lock.release();

    return opened;
  }

  return { kind: 'opened', store: createStore(opened.db, lock.release) };
}

// Resolves symlinks in the folders and in the file itself. A file that does not exist yet resolves
// through its folder.
function resolveStorePath(
  path: string,
): { kind: 'resolved'; realPath: string } | Extract<OpenStore, { kind: 'unreadable' }> {
  try {
    return { kind: 'resolved', realPath: realpathSync(path) };
  } catch (error) {
    if (!isMissingError(error)) {
      return { kind: 'unreadable', path, reason: formatError(error) };
    }
  }

  if (probeLinkExists(path)) {
    return {
      kind: 'unreadable',
      path,
      reason: 'the path is a symlink whose target does not exist',
    };
  }

  try {
    return { kind: 'resolved', realPath: join(realpathSync(dirname(path)), basename(path)) };
  } catch (error) {
    return { kind: 'unreadable', path, reason: formatError(error) };
  }
}

function isMissingError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function probeLinkExists(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

type WriterLock =
  | { readonly kind: 'held'; readonly release: () => void }
  | { readonly kind: 'locked' }
  | { readonly kind: 'failed'; readonly result: OpenStore };

function openWriterLock(path: string, realPath: string): WriterLock {
  let lockDB: Database;

  try {
    lockDB = new Database(`${realPath}-lock`, { create: true });
  } catch (error) {
    return { kind: 'failed', result: { kind: 'unreadable', path, reason: formatError(error) } };
  }

  try {
    lockDB.run('PRAGMA busy_timeout = 0');
    lockDB.run('BEGIN EXCLUSIVE');
  } catch (error) {
    lockDB.close();

    if (isBusyError(error)) {
      return { kind: 'locked' };
    }

    return { kind: 'failed', result: { kind: 'unreadable', path, reason: formatError(error) } };
  }

  return {
    kind: 'held',
    release: () => {
      lockDB.run('ROLLBACK');
      lockDB.close();
    },
  };
}

function isBusyError(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'SQLITE_BUSY' || error.code === 'SQLITE_LOCKED')
  );
}

function readLinkCount(realPath: string): number {
  return statSync(realPath, { throwIfNoEntry: false })?.nlink ?? 0;
}

const BUSY_TIMEOUT_MS = 5000;

// synchronous = FULL keeps a commit across a crash, and secure_delete overwrites deleted content.
function openDatabase(
  path: string,
  realPath: string,
): { kind: 'opened'; db: Database } | Extract<OpenStore, { kind: 'unreadable' }> {
  let db: Database;

  try {
    db = new Database(realPath, { create: true, strict: true, safeIntegers: true });
  } catch (error) {
    return { kind: 'unreadable', path, reason: formatError(error) };
  }

  try {
    const journal = parseRow(db.query('PRAGMA journal_mode = WAL').get());

    if (journal['journal_mode'] !== 'wal') {
      db.close();

      return {
        kind: 'unreadable',
        path,
        reason: 'the store needs a file on disk that can use a write-ahead log',
      };
    }

    db.run('PRAGMA synchronous = FULL');
    db.run('PRAGMA secure_delete = ON');
    db.run('PRAGMA foreign_keys = ON');
    db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    db.close();

    return { kind: 'unreadable', path, reason: formatError(error) };
  }

  return { kind: 'opened', db };
}

// The store reads every integer as a bigint so that none loses precision, then hands back a number
// for each one that a number holds exactly.
function parseRow(row: unknown): SqlRow {
  if (typeof row !== 'object' || row === null) {
    throw new TypeError('the database returned a row that is not an object');
  }

  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [column, parseValue(value)]),
  );
}

const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function parseValue(value: unknown): SqlValue {
  if (typeof value === 'bigint') {
    return value >= MIN_SAFE && value <= MAX_SAFE ? Number(value) : value;
  }

  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    value instanceof Uint8Array
  ) {
    return value;
  }

  throw new TypeError('the database returned a value that is not a SQL value');
}

// The state of one open transaction. It ends when the transaction commits or rolls back.
interface TransactionState {
  ended: boolean;

  // Set when a failing statement made the engine roll back the transaction, so later calls say why.
  rolledBack: boolean;
}

// The transaction itself or one savepoint inside it. Each handle belongs to one scope.
interface Scope {
  state: 'open' | 'suspended' | 'ended';
  readonly transaction: TransactionState;
}

const ROLLED_BACK = 'the database rolled back the transaction';

function createStore(db: Database, releaseLock: () => void): Store {
  let closed = false;
  let active: TransactionState | undefined;

  // Each handle this store gave out, with the ledger write the migration runner makes through it.
  const ledgerWrites = new WeakMap<
    Sql,
    (text: string, params: SqlValue[]) => { changes: number }
  >();

  // A failing statement can end the whole transaction itself, such as INSERT OR ROLLBACK or a full
  // disk. Every later statement would then commit on its own, so each call checks first, and so
  // does the commit.
  const ensureInTransaction = (state: TransactionState): void => {
    if (db.inTransaction) {
      return;
    }

    state.rolledBack = true;
    throw new Error(ROLLED_BACK);
  };

  const runSavepoint = <T>(parent: Scope, depth: number, work: (sql: Sql) => T): T => {
    const name = `store_savepoint_${depth}`;
    const scope: Scope = { state: 'open', transaction: parent.transaction };

    db.run(`SAVEPOINT ${name}`);

    parent.state = 'suspended';

    try {
      const result = work(createSql(scope, depth));

      refuseThenable(result, 'a savepoint must be synchronous');
      ensureInTransaction(scope.transaction);

      db.run(`RELEASE ${name}`);

      return result;
    } catch (error) {
      if (db.inTransaction) {
        db.run(`ROLLBACK TO ${name}`);
        db.run(`RELEASE ${name}`);
      }

      throw error;
    } finally {
      scope.state = 'ended';
      parent.state = 'open';
    }
  };

  const createSql = (scope: Scope, depth: number): Sql => {
    const ensureUsable = (): void => {
      if (scope.state === 'ended' || scope.transaction.ended || scope.transaction.rolledBack) {
        const message = scope.transaction.rolledBack ? ROLLED_BACK : 'this transaction has ended';

        throw new Error(message);
      }

      if (scope.state === 'suspended') {
        throw new Error('this handle is suspended while a savepoint is open');
      }

      ensureInTransaction(scope.transaction);
    };

    const prepare = (text: string, isLedgerWrite = false) => {
      ensureUsable();

      const refusal = pickStatementRefusal(parseStatementText(text), { isLedgerWrite });

      if (refusal !== undefined) {
        throw new Error(refusal);
      }

      return db.query(text);
    };

    const sql: Sql = {
      run: (text, ...params) => ({ changes: prepare(text).run(...params).changes }),
      get: (text, ...params) => {
        const row: unknown = prepare(text).get(...params);

        return row === null ? undefined : parseRow(row);
      },
      all: (text, ...params) => {
        const rows: unknown[] = prepare(text).all(...params);

        return rows.map((row) => parseRow(row));
      },
      savepoint: (work) => {
        ensureUsable();

        return runSavepoint(scope, depth + 1, work);
      },
    };

    ledgerWrites.set(sql, (text, params) => ({
      changes: prepare(text, true).run(...params).changes,
    }));

    return sql;
  };

  return {
    transaction: (work) => {
      if (closed) {
        throw new Error('the store is closed');
      }

      if (active !== undefined) {
        throw new Error('a transaction cannot be nested; use savepoint');
      }

      const state: TransactionState = { ended: false, rolledBack: false };
      const scope: Scope = { state: 'open', transaction: state };

      active = state;

      try {
        db.run('BEGIN IMMEDIATE');

        const result = work(createSql(scope, 0));

        refuseThenable(result, 'a transaction must be synchronous');
        ensureInTransaction(state);

        db.run('COMMIT');

        return result;
      } catch (error) {
        if (db.inTransaction) {
          db.run('ROLLBACK');
        }

        throw error;
      } finally {
        state.ended = true;
        scope.state = 'ended';
        active = undefined;
      }
    },
    writeLedger: (sql, text, ...params) => {
      const writeLedger = ledgerWrites.get(sql);

      if (writeLedger === undefined) {
        throw new Error('this handle belongs to another store');
      }

      return writeLedger(text, params);
    },
    readCatalog: (sql) => {
      if (!ledgerWrites.has(sql)) {
        throw new Error('this handle belongs to another store');
      }

      const rows = sql.all(
        `SELECT type, name, tbl_name AS "table", coalesce(sql, '') AS definition
         FROM sqlite_schema WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`,
      );

      return rows.map((row) => toCatalogEntry(row));
    },
    scrub: () => {
      if (closed) {
        throw new Error('the store is closed');
      }

      if (active !== undefined) {
        throw new Error('scrub runs outside a transaction');
      }

      // A checkpoint waits on readers through the busy timeout and would block the process. A
      // reader that is still busy fails scrub at once, so the caller can retry.
      db.run('PRAGMA busy_timeout = 0');

      let checkpoint: SqlRow;

      try {
        checkpoint = parseRow(db.query('PRAGMA wal_checkpoint(TRUNCATE)').get());
      } finally {
        db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      }

      if (checkpoint['busy'] !== 0) {
        throw new Error(
          'a reader kept the write-ahead log from being cleared; scrub again once it finishes',
        );
      }
    },
    close: () => {
      if (closed) {
        return;
      }

      if (active !== undefined) {
        throw new Error('the store cannot close inside a transaction');
      }

      closed = true;

      db.close();

      releaseLock();
    },
  };
}

function refuseThenable(value: unknown, message: string): void {
  if (!isThenable(value)) {
    return;
  }

  void ignoreRejection(value);
  throw new Error(message);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

// The work's later writes are refused once its scope ends, and that refusal would otherwise
// surface as an unhandled rejection.
async function ignoreRejection(value: PromiseLike<unknown>): Promise<void> {
  try {
    await value;
  } catch {
    // The caller already got the synchronous refusal.
  }
}

// sqlite_schema holds text in every column the catalog reads.
function toCatalogEntry(row: SqlRow): CatalogEntry {
  const type = row['type'];
  const name = row['name'];
  const table = row['table'];
  const definition = row['definition'];

  if (
    typeof type !== 'string' ||
    typeof name !== 'string' ||
    typeof table !== 'string' ||
    typeof definition !== 'string'
  ) {
    throw new TypeError('the database returned a catalog row that is not text');
  }

  return { type, name, table, definition };
}
