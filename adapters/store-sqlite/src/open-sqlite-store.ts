import { Database } from 'bun:sqlite';
import { lstatSync, realpathSync, statSync, statfsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely, sql } from 'kysely';
import { pickNetworkFilesystem } from './pick-network-filesystem.ts';
import { buildSqliteWorkerDialect } from './sqlite/build-sqlite-worker-dialect.ts';

export type OpenStore =
  | { readonly kind: 'opened'; readonly store: Store }
  | { readonly kind: 'locked'; readonly path: string }
  | { readonly kind: 'hard-linked'; readonly path: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly reason: string };

export interface SqliteStoreOptions {
  // Gets each error a commit hook threw. The write that queued the hook still returns its result.
  readonly onCommitHookError: (error: unknown) => void;
}

// The writer lock is a transaction held open on a sidecar file beside the real path, so a symlink
// or another spelling meets the same lock; it ends when the holder dies or drops the store. Queries
// run on a worker thread, so a long one leaves the event loop free.
export async function openSqliteStore(
  path: string,
  options: SqliteStoreOptions,
): Promise<OpenStore> {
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

  const opened = await openDatabase(path, resolved.realPath);

  if (opened.kind === 'unreadable') {
    lock.release();

    return opened;
  }

  const store = createStore({ db: opened.db, onCommitHookError: options.onCommitHookError });
  const life: { closing: Promise<void> | undefined } = { closing: undefined };

  return {
    kind: 'opened',
    store: {
      ...store,

      // The first call closes the store and then releases the lock; every later call shares it.
      close: () => {
        if (store.isInTransaction()) {
          return store.close();
        }

        life.closing ??= closeAndRelease(store, lock.release);

        return life.closing;
      },
    },
  };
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

// Secure delete overwrites deleted content, so an erased value leaves no trace in free pages.
async function openDatabase(
  path: string,
  realPath: string,
): Promise<{ kind: 'opened'; db: Kysely<unknown> } | Extract<OpenStore, { kind: 'unreadable' }>> {
  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(realPath, { secureDelete: true }),
  });

  try {
    const journal = await sql`pragma journal_mode`.execute(db);

    const [row] = journal.rows;

    if (
      typeof row === 'object' &&
      row !== null &&
      'journal_mode' in row &&
      row.journal_mode === 'wal'
    ) {
      return { kind: 'opened', db };
    }

    await db.destroy();

    return {
      kind: 'unreadable',
      path,
      reason: 'the store needs a file on disk that can use a write-ahead log',
    };
  } catch (error) {
    await db.destroy();

    return { kind: 'unreadable', path, reason: formatError(error) };
  }
}

async function closeAndRelease(store: Store, release: () => void): Promise<void> {
  try {
    await store.close();
  } finally {
    release();
  }
}
