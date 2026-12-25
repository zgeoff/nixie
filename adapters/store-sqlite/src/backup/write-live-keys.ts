import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import { match } from 'ts-pattern';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { readMarkedCopy } from './read-marked-copy.ts';
import { readStoreFiles } from './read-store-files.ts';
import { readStoreIssue } from './read-store-issue.ts';
import type { RefusedRestore, RestoreWork } from './types.ts';

export interface LiveKeys {
  readonly kind: 'written';
  readonly path: string;

  // The restore puts back the copy that an upgrade of this store took, which hasn't started well.
  readonly putsBack: boolean;
}

// Copies the store at the data path, under the lock the restore holds, and returns the path of its
// keys.
export async function writeLiveKeys(
  work: RestoreWork,
  keysFolder: string,
): Promise<LiveKeys | RefusedRestore> {
  const request = work.request;
  const steps = work.steps;
  const lock = work.lock;
  const storeFiles = readStoreFiles(request.dataPath, lock.realPath);

  const issue = await readStoreIssue(lock.realPath, steps.readBytes);

  if (issue !== null) {
    return buildDamageRefusal(request.dataPath, storeFiles, issue);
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
        buildDamageRefusal(request.dataPath, storeFiles, damaged.reason),
      )
      .with({ kind: 'unreadable' }, (unreadable) => ({
        kind: 'refused' as const,
        reason: 'store-unreadable',
        detail: `${request.dataPath}: ${unreadable.reason}; check that this user can read and write the store and its folder, and that the disk has room, then try again`,
      }))
      .exhaustive();
  }

  try {
    await steps.writeCopy(opened.store, {
      folder: keysFolder,
      copyID: request.ids.uuid(),
      takenAtMs: request.clock.now(),
      apart: KEY_TABLES,
      seqFrom: LOG_SEQ,
      lineID: request.ids.uuid(),
    });

    const lineID = await opened.store.readLineID();
    const marked = await readMarkedCopy(request.dataPath, lineID);

    return {
      kind: 'written',
      path: join(keysFolder, COPY_FILES.apart),
      putsBack: marked !== null && realpathSync(marked.folder) === realpathSync(work.files.from),
    };
  } catch (error) {
    // Another program may lock only the writes, which still lets the store open.
    if (isLockError(error)) {
      return buildLockRefusal(request.dataPath);
    }

    // The open reads only the start of the file, and the copy reads every page.
    if (error instanceof DatabaseError && isDamageError(error)) {
      return buildDamageRefusal(request.dataPath, storeFiles, error.message);
    }

    throw error;
  } finally {
    await opened.store.close();
  }
}

function buildDamageRefusal(dataPath: string, storeFiles: string, reason: string): RefusedRestore {
  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${dataPath}: ${reason}; to restore with the backup's own keys, move the store aside first with ${storeFiles}, and anything you forgot after the backup comes back`,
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
