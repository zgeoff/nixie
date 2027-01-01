import { existsSync, realpathSync, statSync } from 'node:fs';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { readStoreRefusal } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { isSystemError } from '../backup/is-system-error.ts';
import type { OpenStore } from '../open-reported-store.ts';
import { openWriterLock } from '../open-writer-lock.ts';
import type { HeldWriterLock } from '../open-writer-lock.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { readStoreFile } from './read-store-file.ts';
import type { CheckedFile } from './types.ts';

type Inspection = CheckedFile | Exclude<OpenStore, { kind: 'opened' | 'hard-linked' }>;

const UNREADABLE =
  'nixie could not read the store. Keep the original and check the data path and its permissions';

// The writer must see the same file and log under its lock. A confirmed restore can also move
// an unreadable database aside, provided it is still the one that failed inspection.
export async function readInstalledFile(
  path: string,
  installation: Parameters<typeof readStoreRefusal>[1],
  held?: HeldWriterLock,
): Promise<Inspection> {
  try {
    const realPath = realpathSync(path);
    const before = readIdentity(realPath);
    const logged = (before.log?.size ?? 0n) > 0n;

    // Every running nixie holds this lock. Never stage its data or race its checkpoints.
    // A stopped copy can lack the lock file. Inspect it before creating anything permanent.
    const guard =
      logged && held === undefined && existsSync(`${realPath}-lock`)
        ? openWriterLock(realPath)
        : null;

    if (guard !== null && guard.kind !== 'held') {
      return guard;
    }

    const source = logged ? 'logged' : 'installed';

    const issue = await readStoreFile(
      realPath,
      async (store, db) => {
        if (installation.isReplacing) {
          const other = await readForeignStore(db, path);

          if (other !== null) {
            return other;
          }
        }

        return readStoreRefusal(store, installation);
      },
      source,
    )
      .finally(() => guard?.release())
      .catch((error: unknown) => {
        if (installation.isReplacing && isDamageError(error)) {
          return { kind: 'damaged', reason: UNREADABLE } as const;
        }

        throw error;
      });

    if (issue?.kind === 'refused') {
      return issue;
    }

    return {
      kind: 'checked',
      damage: issue?.reason ?? null,
      probeUnchanged: (locked) => {
        try {
          return locked === realPath && Bun.deepEquals(before, readIdentity(locked));
        } catch (error) {
          if (!isSystemError(error)) {
            throw error;
          }

          return false;
        }
      },
    };
  } catch (error) {
    if (isLockError(error)) {
      return { kind: 'locked', path };
    }

    if (!isSystemError(error)) {
      throw error;
    }

    return {
      kind: 'unreadable',
      path,
      reason:
        'code' in error &&
        (error.code === 'ENOSPC' || error.code === 'SQLITE_FULL' || error.code === 'EDQUOT')
          ? 'make room beside the store for a temporary copy of the database and its write-ahead log, then try again'
          : UNREADABLE,
      ...(isDamageError(error) ? { isDamaged: true } : {}),
    };
  }
}

function readIdentity(realPath: string) {
  const readFile = (suffix: string) => {
    const stats = statSync(realPath + suffix, { bigint: true, throwIfNoEntry: false });

    return stats === undefined
      ? null
      : {
          device: stats.dev,
          inode: stats.ino,
          size: stats.size,
          changedAtNs: stats.ctimeNs,
        };
  };

  return { data: readFile(''), log: readFile('-wal'), journal: readFile('-journal') };
}

const tableRows = z.array(z.object({ name: z.string() }));

async function readForeignStore(db: Kysely<unknown>, path: string) {
  const tables = await sql`select name from sqlite_schema where type = 'table'`.execute(db);

  const names = new Set(tableRows.parse(tables.rows).map((row) => row.name));

  const missing = [LOG_SEQ.table, ...KEY_TABLES].filter((name) => !names.has(name));

  if (names.size === 0 || missing.length === 0) {
    return null;
  }

  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${path} holds no ${missing.join(' or ')} table, so it may be another program's database; check NIXIE_DATA_PATH, or move that file aside, then run the restore again`,
  } as const;
}
