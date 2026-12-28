import { join } from 'node:path';
import { SET_FILES, SHARED_FILES, parseFloor } from '@heynixie/backup-set';
import type { Receipt } from '@heynixie/backup-set';
import { readOptionalText } from '@zgeoff/std';
import type { Repositories, Retention } from '../types.ts';
import { writeTextWhole } from '../utils/write-text-whole.ts';
import { listWaitingSets } from './list-waiting-sets.ts';
import type { WaitingSet } from './list-waiting-sets.ts';
import { publishSet } from './publish-set.ts';
import { readCheckedSet } from './read-checked-set.ts';

export interface PublishOptions {
  readonly backupDir: string;
  readonly filesDir: string | null;
  readonly retention: Retention;
}

// Ships each set that waits, and leaves a receipt in each. Resolves to the receipts.
export async function publishSets(
  repositories: Repositories,
  options: PublishOptions,
): Promise<readonly Receipt[]> {
  const receipts: Receipt[] = [];

  const waiting = await listWaitingSets(options.backupDir);

  // An older host could retire a waiting set before removing its directory.
  const text = await readOptionalText(join(options.backupDir, SHARED_FILES.floor));

  const floor = text === undefined ? 0 : parseFloor(text);

  if (floor === null) {
    throw new Error(
      `${SHARED_FILES.floor} in the backup folder can't be read, so no set is published`,
    );
  }

  for (const set of waiting) {
    if (set.set <= floor) {
      continue;
    }

    const receipt = await publishWaitingSet(repositories, set, options);

    await writeTextWhole(join(set.folder, SET_FILES.receipt), JSON.stringify(receipt));

    receipts.push(receipt);
  }

  return receipts;
}

async function publishWaitingSet(
  repositories: Repositories,
  waiting: WaitingSet,
  options: PublishOptions,
): Promise<Receipt> {
  const checked = await readCheckedSet(waiting);

  const fail = (failure: string): Receipt => ({
    format: 1,
    set: waiting.set,
    outcome: 'failed',
    failure,
  });

  if (checked.kind === 'broken') {
    return fail(checked.failure);
  }

  const filesDir =
    checked.manifest.stagedFiles === undefined
      ? options.filesDir
      : join(waiting.folder, SET_FILES.files);

  if (checked.manifest.hasFilesFolder && filesDir === null) {
    return fail("nixie keeps its files in a folder; set the job's NIXIE_FILES_DIR to it");
  }

  return publishSet(repositories, {
    folder: waiting.folder,
    manifest: checked.manifest,
    filesDir: checked.manifest.hasFilesFolder ? filesDir : null,
    retention: options.retention,
  });
}
