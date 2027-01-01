import { realpathSync, statSync } from 'node:fs';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { readStoreRefusal } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { isSystemError } from '../backup/is-system-error.ts';
import type { OpenStore } from '../open-reported-store.ts';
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
): Promise<Inspection> {
  try {
    const realPath = realpathSync(path);
    const before = readIdentity(realPath);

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
      'installed',
    ).catch((error: unknown) => {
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
      reason: UNREADABLE,
      ...(isDamageError(error) ? { isDamaged: true } : {}),
    };
  }
}

function readIdentity(realPath: string) {
  return ['', '-wal', '-journal'].map((suffix) => {
    const stats = statSync(realPath + suffix, { bigint: true, throwIfNoEntry: false });

    return stats === undefined ? null : [stats.dev, stats.ino, stats.size, stats.ctimeNs];
  });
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
