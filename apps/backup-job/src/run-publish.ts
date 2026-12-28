import { statSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { SHARED_FILES } from '@heynixie/backup-set';
import type { FetchAnswer, Receipt } from '@heynixie/backup-set';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { answerFetchRequest } from './fetch/answer-fetch-request.ts';
import { publishSets } from './publish/publish-sets.ts';
import type { PublishOptions } from './publish/publish-sets.ts';
import type { Repositories } from './types.ts';
import { isInside } from './utils/is-inside.ts';
import { resolveRealPath } from './utils/resolve-real-path.ts';

export type PublishEnd =
  | {
      readonly kind: 'ran';
      readonly receipts: readonly Receipt[];

      // The answer to nixie's check, or null when nixie asked for none.
      readonly answer: FetchAnswer | null;
    }

  // Another job, or a restore, holds the folder.
  | { readonly kind: 'locked' }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Hold the folder lock through publication, retention and the restore check so another job
// cannot rotate snapshots while this one is using them.
export async function runPublish(
  repositories: Repositories,
  options: PublishOptions,
): Promise<PublishEnd> {
  if (statSync(options.backupDir, { throwIfNoEntry: false })?.isDirectory() !== true) {
    return {
      kind: 'refused',
      reason: 'no-folder',
      detail: `${options.backupDir} is no folder. Check that the job sees nixie's backup folder.`,
    };
  }

  // A snapshot of a symlink holds the link alone.
  const backupDir = await realpath(options.backupDir);

  // Check separation even when the live folder is missing. Only older sets read from it.
  const filesDir = options.filesDir === null ? null : resolveRealPath(options.filesDir);

  // A snapshot of the files would hold the staged keys, which the data must never sit beside.
  if (filesDir !== null && (isInside(filesDir, backupDir) || isInside(backupDir, filesDir))) {
    return {
      kind: 'refused',
      reason: 'folders-overlap',
      detail:
        'NIXIE_FILES_DIR and NIXIE_BACKUP_DIR are one inside the other; set each as nixie has it',
    };
  }

  const locked = await withFileLock(join(backupDir, SHARED_FILES.lock), async () => {
    const receipts = await publishSets(repositories, { ...options, backupDir, filesDir });

    return { receipts, answer: await answerFetchRequest(repositories, backupDir) };
  });

  if (locked.kind !== 'ran') {
    return { kind: 'locked' };
  }

  const receipts = locked.value.receipts;

  return receipts === null
    ? {
        kind: 'refused',
        reason: 'no-folder',
        detail:
          "An older backup needs nixie's live files folder. Check NIXIE_FILES_DIR and run nixie health to see how to restore missing files.",
      }
    : { kind: 'ran', receipts, answer: locked.value.answer };
}
