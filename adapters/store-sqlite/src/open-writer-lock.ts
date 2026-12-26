import { Database } from 'bun:sqlite';
import { lstatSync, realpathSync, statfsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pickNetworkFilesystem } from './pick-network-filesystem.ts';

export interface HeldWriterLock {
  readonly kind: 'held';
  readonly path: string;

  // The store's file with every symlink resolved, which the lock guards.
  readonly realPath: string;
  readonly release: () => void;
}

export type WriterLock =
  | HeldWriterLock
  | { readonly kind: 'locked'; readonly path: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly reason: string };

// The writer lock is a transaction held open on a sidecar file beside the real path, so a symlink
// or another spelling meets the same lock; it ends when the holder dies or releases it. The store
// file need not exist, so a caller can hold the lock while it puts a store in place.
export function openWriterLock(path: string): WriterLock {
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

  let lockDB: Database;

  try {
    lockDB = new Database(`${resolved.realPath}-lock`, { create: true });
  } catch (error) {
    return { kind: 'unreadable', path, reason: formatError(error) };
  }

  try {
    lockDB.run('PRAGMA busy_timeout = 0');
    lockDB.run('BEGIN EXCLUSIVE');
  } catch (error) {
    lockDB.close();

    if (isBusyError(error)) {
      return { kind: 'locked', path };
    }

    return { kind: 'unreadable', path, reason: formatError(error) };
  }

  return {
    kind: 'held',
    path,
    realPath: resolved.realPath,
    release: () => {
      lockDB.run('ROLLBACK');
      lockDB.close();
    },
  };
}

// Resolves symlinks in the folders and in the file itself. A file that does not exist yet resolves
// through its folder.
function resolveStorePath(
  path: string,
): { kind: 'resolved'; realPath: string } | Extract<WriterLock, { kind: 'unreadable' }> {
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

function isBusyError(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'SQLITE_BUSY' || error.code === 'SQLITE_LOCKED')
  );
}
