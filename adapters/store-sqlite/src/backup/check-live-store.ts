import { EVENTS_OWNER } from '@heynixie/events';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { readStoreFiles } from './read-store-files.ts';
import { readStoreIssue } from './read-store-issue.ts';
import type { RefusedRestore, RestoreWork } from './types.ts';

const checkedRows = z.array(z.object({ integrity_check: z.string() }));

// A restore replaces the store only when it is whole and no other program writes to it.
export async function checkLiveStore(work: RestoreWork): Promise<RefusedRestore | null> {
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
    return await opened.store.withWriteTransaction(async (tx) => {
      const checked = await sql`pragma integrity_check(1)`.execute(EVENTS_OWNER.toTables(tx));

      const damage = checkedRows.parse(checked.rows).find((row) => row.integrity_check !== 'ok');

      return damage === undefined
        ? null
        : buildDamageRefusal(
            work,
            storeFiles,
            damage.integrity_check.replaceAll(/\s+/gu, ' ').trim(),
          );
    });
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

  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${dataPath}: ${reason}; to restore, move the store aside first with ${storeFiles}; anything you forgot after the backup can come back`,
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
