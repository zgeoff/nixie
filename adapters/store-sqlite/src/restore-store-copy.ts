import { Database, constants } from 'bun:sqlite';
import { chmodSync, copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COPY_MARK_TABLE, writeJoined } from '@heynixie/storage';
import type { Joined } from '@heynixie/storage';
import { Kysely } from 'kysely';
import { buildSqliteWorkerDialect } from './sqlite/build-sqlite-worker-dialect.ts';
import { toSnapshotURL } from './sqlite/to-snapshot-url.ts';

export interface RestoreRequest {
  readonly dataPath: string;

  // The matching key file.
  readonly apartPath: string;
  readonly apart: readonly string[];
  readonly storePath: string;
}

// Builds a store from a copy's data and keys beside where it goes, then moves it into place, so a
// cut restore leaves no store that could start.
export async function restoreStoreCopy(
  request: RestoreRequest,
): Promise<Joined | { readonly kind: 'refused'; readonly reason: 'store-exists' }> {
  if (existsSync(request.storePath)) {
    return { kind: 'refused', reason: 'store-exists' };
  }

  if (!probeCopyMark(request.dataPath) || !probeCopyMark(request.apartPath)) {
    return { kind: 'refused', reason: 'no-mark' };
  }

  const partial = `${request.storePath}.partial`;

  // SQLite would replay a log that a cut restore left into the new file, bringing back its pages.
  const leftOver = [
    partial,
    `${partial}-wal`,
    `${partial}-shm`,
    `${request.storePath}-wal`,
    `${request.storePath}-shm`,
  ];

  for (const path of leftOver) {
    rmSync(path, { force: true });
  }

  copyFileSync(request.dataPath, partial);

  // What carried the backup here can have opened its files to other users, and the copy takes that mode.
  chmodSync(partial, 0o600);

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(pathToFileURL(partial).href, {
      secureDelete: true,
      fileURLs: true,
    }),
  });

  let joined: Joined;

  try {
    joined = await writeJoined(db, {
      apartPath: toSnapshotURL(request.apartPath),
      tables: request.apart,
    });
  } finally {
    await db.destroy();
  }

  if (joined.kind === 'refused') {
    rmSync(partial, { force: true });

    return joined;
  }

  renameSync(partial, request.storePath);

  return joined;
}

// Whether the file is a SQLite file with a copy mark's table. A file no copy wrote, such as another
// program's database or no database at all, makes the join throw.
function probeCopyMark(path: string): boolean {
  let db: Database;

  try {
    db = new Database(
      toSnapshotURL(path),
      constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
    );
  } catch {
    return false;
  }

  try {
    return (
      db
        .query('select 1 from sqlite_schema where type = ? and name = ?')
        .get('table', COPY_MARK_TABLE) !== null
    );
  } catch {
    return false;
  } finally {
    db.close();
  }
}
