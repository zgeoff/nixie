import { Database } from 'bun:sqlite';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER } from '@heynixie/events';
import { COPY_MARK_TABLE } from '@heynixie/storage';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { copyStore } from '../staging/copy-store.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_KEYS_SUFFIX } from './constants.ts';
import { isSystemError } from './is-system-error.ts';
import { readMarkedCopy } from './read-marked-copy.ts';
import { readStoreFiles } from './read-store-files.ts';
import { readStoreIssue } from './read-store-issue.ts';
import type { RefusedRestore, RestoreWork } from './types.ts';

const checkedRows = z.array(z.object({ integrity_check: z.string() }));

// A restore can skip the hold only for a failed upgrade on this store with no intervening work.
export async function checkLiveStore(work: RestoreWork): Promise<boolean | RefusedRestore> {
  const request = work.request;
  const steps = work.steps;
  const lock = work.lock;
  const storeFiles = readStoreFiles(request.dataPath, lock.realPath);

  const issue = await readStoreIssue(lock.realPath, steps.readBytes);

  if (issue !== null) {
    return buildDamageRefusal(work, storeFiles, issue);
  }

  const opened = await steps.openStore(request.dataPath, {
    writerLock: lock,
    log: request.log,
  });

  if (opened.kind !== 'opened') {
    return match(opened)
      .with({ kind: 'locked' }, () => buildLockRefusal(request.dataPath))
      .with({ kind: 'hard-linked' }, () => ({
        kind: 'refused' as const,
        reason: 'store-hard-linked',
        detail: `${request.dataPath} has a second hard link`,
      }))
      .with({ kind: 'unreadable', isDamaged: true }, (damaged) =>
        buildDamageRefusal(work, storeFiles, damaged.reason),
      )
      .with({ kind: 'unreadable' }, (unreadable) => ({
        kind: 'refused' as const,
        reason: 'store-unreadable',
        detail: `${request.dataPath}: ${unreadable.reason}; check that this user can read and write the store and its folder, and that the disk has room, then try again`,
      }))
      .exhaustive();
  }

  try {
    // Taking a write transaction detects a writer that lets readers through.
    const head = await opened.store.withWriteTransaction(async (tx) => {
      const db = EVENTS_OWNER.toTables(tx);

      const checked = await sql`pragma integrity_check(1)`.execute(db);

      const damage = checkedRows.parse(checked.rows).find((row) => row.integrity_check !== 'ok');

      if (damage !== undefined) {
        return buildDamageRefusal(
          work,
          storeFiles,
          damage.integrity_check.replaceAll(/\s+/gu, ' ').trim(),
        );
      }

      const row = await db
        .selectFrom('events_log')
        .select((eb) => eb.fn.max('seq').as('seq'))
        .executeTakeFirstOrThrow();

      return row.seq ?? 0;
    });

    if (typeof head !== 'number') {
      return head;
    }

    if (work.files.backupKeys === null) {
      const folder = `${lock.realPath}${RESTORE_KEYS_SUFFIX}`;

      await copyStore(opened.store, { folder, ids: request.ids, clock: request.clock });

      // Only this private, temporary set of keys can stand in for the ones stripped
      // after a successful upgrade. Keep its real history for the legacy join.
      const keys = new Database(join(folder, COPY_FILES.apart));

      try {
        keys.run(`alter table ${COPY_MARK_TABLE} drop column paired`);
      } finally {
        keys.close();
      }

      return false;
    }

    const lineID = await opened.store.readLineID();
    const marked = await readMarkedCopy(request.dataPath, lineID);

    if (marked === null || realpathSync(marked.folder) !== realpathSync(work.files.from)) {
      return false;
    }

    const copy = new Database(work.files.backupData, { readonly: true });

    try {
      const mark = copy
        .query(
          `select 1 from ${COPY_MARK_TABLE} where seq = ? and json_extract(lines, '$[#-1].lineID') = ?`,
        )
        .get(head, lineID);

      return mark !== null;
    } catch (error) {
      if (!isSystemError(error)) {
        throw error;
      }

      return false;
    } finally {
      copy.close();
    }
  } catch (error) {
    // Another program may lock only the writes, which still lets the store open.
    if (isLockError(error)) {
      return buildLockRefusal(request.dataPath);
    }

    // The open reads only the start of the file, and the integrity check reads every page.
    if (error instanceof DatabaseError && isDamageError(error)) {
      return buildDamageRefusal(work, storeFiles, error.message);
    }

    throw error;
  } finally {
    await opened.store.close();
  }
}

function buildDamageRefusal(work: RestoreWork, storeFiles: string, reason: string): RefusedRestore {
  const dataPath = work.request.dataPath;

  if (work.files.backupKeys === null) {
    return {
      kind: 'refused',
      reason: 'store-unreadable',
      detail: `${dataPath}: ${reason}. This upgrade copy needs keys from the damaged store. Keep the damaged store and restore a complete backup with its own keys to a separate data path.`,
    };
  }

  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${dataPath}: ${reason}; to restore, move the store aside first with ${storeFiles}, and anything you forgot after the backup can come back`,
  };
}

// The restore holds nixie's writer lock, so only another program can lock the store's own file.
function buildLockRefusal(dataPath: string): RefusedRestore {
  return {
    kind: 'refused',
    reason: 'store-locked',
    detail: `${dataPath} is locked by another program, such as a database tool; try again once it has ended`,
  };
}
