import { statSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { SHARED_FILES } from '@heynixie/backup-set';
import type { FetchAnswer, Receipt } from '@heynixie/backup-set';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { answerFetchRequest } from './fetch/answer-fetch-request.ts';
import { publishSets } from './publish/publish-sets.ts';
import type { PublishOptions } from './publish/publish-sets.ts';
import type { Repositories } from './types.ts';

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

// Ships each set that waits, then answers a check. It holds the folder's lock throughout, because
// each set keeps its own keys alone, so two jobs at once could each remove the other's.
export async function runPublish(
  repositories: Repositories,
  options: PublishOptions,
): Promise<PublishEnd> {
  const missing = [options.backupDir, options.filesDir].find(
    (folder) =>
      folder !== null && statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true,
  );

  if (missing !== undefined && missing !== null) {
    return {
      kind: 'refused',
      reason: 'no-folder',
      detail: `${missing} is no folder; check that the job sees nixie's folders. nixie makes each one when it starts, but never the files folder while files that it keeps are missing: nixie health says how to put them back`,
    };
  }

  // A snapshot of a symlink holds the link alone.
  const backupDir = await realpath(options.backupDir);

  const filesDir = options.filesDir === null ? null : await realpath(options.filesDir);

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

  return locked.kind === 'ran' ? { kind: 'ran', ...locked.value } : { kind: 'locked' };
}

function isInside(path: string, folder: string): boolean {
  const way = relative(folder, path);

  return way !== '..' && !way.startsWith('../');
}
