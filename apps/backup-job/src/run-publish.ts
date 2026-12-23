import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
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
    (folder) => folder !== null && !existsSync(folder),
  );

  if (missing !== undefined && missing !== null) {
    return {
      kind: 'refused',
      reason: 'no-folder',
      detail: `${missing} isn't there; nixie makes it when it starts, so check that the job sees nixie's folders`,
    };
  }

  // A snapshot of a symlink holds the link alone.
  const backupDir = await realpath(options.backupDir);

  const filesDir = options.filesDir === null ? null : await realpath(options.filesDir);

  const locked = await withFileLock(join(backupDir, SHARED_FILES.lock), async () => {
    const receipts = await publishSets(repositories, { ...options, backupDir, filesDir });

    return { receipts, answer: await answerFetchRequest(repositories, backupDir) };
  });

  return locked.kind === 'ran' ? { kind: 'ran', ...locked.value } : { kind: 'locked' };
}
