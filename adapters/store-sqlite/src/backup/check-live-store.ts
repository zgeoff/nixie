import { Database, constants } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { toSnapshotURL } from '../sqlite/to-snapshot-url.ts';
import { isSystemError } from './is-system-error.ts';
import type { RefusedRestore, RestoreWork } from './types.ts';

export type LiveStore =
  | { readonly kind: 'replaceable' }

  // SQLite can't open it, and what it still holds may matter to the user.
  | { readonly kind: 'damaged'; readonly reason: string }
  | RefusedRestore;

// Whether the restore may put another store in place of this one. The open and close also clear the
// log that a killed nixie leaves.
export async function checkLiveStore(work: RestoreWork): Promise<LiveStore> {
  const request = work.request;
  const missing = readMissingTables(work.lock.realPath);

  if (missing.length > 0) {
    return {
      kind: 'refused',
      reason: 'store-unreadable',
      detail: `${request.dataPath} holds no ${missing.join(' or ')} table, so it may be another program's database; check NIXIE_DATA_PATH, or move that file aside, then run the restore again`,
    };
  }

  const opened = await work.steps.openStore(request.dataPath, {
    writerLock: work.lock,
    log: request.log,
    installation: { features: request.features, roles: request.roles, isReplacing: true },
  });

  if (opened.kind !== 'opened') {
    return match(opened)
      .returnType<LiveStore>()
      .with({ kind: 'refused' }, (refusal) => refusal)
      .with({ kind: 'locked' }, () => buildLockRefusal(request.dataPath))
      .with({ kind: 'hard-linked' }, () => ({
        kind: 'refused',
        reason: 'store-hard-linked',
        detail: `${request.dataPath} has a second hard link`,
      }))
      .with({ kind: 'unreadable', isDamaged: true }, (damaged) => ({
        kind: 'damaged',
        reason: damaged.reason,
      }))
      .with({ kind: 'unreadable' }, (unreadable) => ({
        kind: 'refused',
        reason: 'store-unreadable',
        detail: `${request.dataPath}: ${unreadable.reason}; check that this user can read and write the store and its folder, and that the disk has room, then try again`,
      }))
      .exhaustive();
  }

  try {
    // Another program may lock only the writes, which still lets the store open.
    await opened.store.withWriteTransaction(() => Promise.resolve());

    return { kind: 'replaceable' };
  } catch (error) {
    if (isLockError(error)) {
      return buildLockRefusal(request.dataPath);
    }

    if (error instanceof DatabaseError && isDamageError(error)) {
      return { kind: 'damaged', reason: error.message };
    }

    throw error;
  } finally {
    await opened.store.close();
  }
}

const tableRows = z.array(z.object({ name: z.string() }));

// The tables of every nixie store that a database with tables lacks. It gives none for a file that
// it can't read, which the open reports.
function readMissingTables(storePath: string): readonly string[] {
  try {
    using db = openUnchanged(storePath);

    const rows = tableRows.parse(
      db.query("select name from sqlite_schema where type = 'table'").all(),
    );

    const names = new Set(rows.map((row) => row.name));

    return names.size === 0
      ? []
      : [LOG_SEQ.table, ...KEY_TABLES].filter((name) => !names.has(name));
  } catch (error) {
    if (isSystemError(error)) {
      return [];
    }

    throw error;
  }
}

// A plain read makes a log beside a store that has none, and refuses a file that a kill left part way
// through a write. An immutable read does neither, but misses what is in a log that is there.
function openUnchanged(storePath: string): Database {
  return existsSync(`${storePath}-wal`)
    ? new Database(storePath, { readonly: true })
    : new Database(
        toSnapshotURL(storePath),
        constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
      );
}

// The restore holds nixie's writer lock, so only another program can lock the store's own file.
function buildLockRefusal(dataPath: string): RefusedRestore {
  return {
    kind: 'refused',
    reason: 'store-locked',
    detail: `${dataPath} is locked by another program, such as a database tool; try again once it has ended`,
  };
}
