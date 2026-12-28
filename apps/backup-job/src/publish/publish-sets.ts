import { lstatSync } from 'node:fs';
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

// Leave a receipt for each set shipped. Return null if a set must wait for its live files.
export async function publishSets(
  repositories: Repositories,
  options: PublishOptions,
): Promise<readonly Receipt[] | null> {
  const receipts: Receipt[] = [];

  const waiting = await listWaitingSets(options.backupDir);

  const lastSelfContained = waiting.findLast(
    (set) =>
      set.manifest !== null &&
      (!set.manifest.hasFilesFolder || set.manifest.stagedFiles !== undefined),
  );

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

    const canWait = lastSelfContained === undefined || set.set > lastSelfContained.set;

    const receipt = await publishWaitingSet(repositories, set, options, canWait);

    if (receipt === null) {
      return null;
    }

    await writeTextWhole(join(set.folder, SET_FILES.receipt), JSON.stringify(receipt));

    receipts.push(receipt);
  }

  return receipts;
}

async function publishWaitingSet(
  repositories: Repositories,
  waiting: WaitingSet,
  options: PublishOptions,
  canWait: boolean,
): Promise<Receipt | null> {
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

  if (
    checked.manifest.hasFilesFolder &&
    checked.manifest.stagedFiles === undefined &&
    filesDir !== null &&
    lstatSync(filesDir, { throwIfNoEntry: false })?.isDirectory() !== true
  ) {
    // Write the failure before shipping a newer set. Retrying this one later would
    // give it a higher publish number and make it the default restore.
    return canWait ? null : fail('The live files folder was missing when a newer backup arrived.');
  }

  return publishSet(repositories, {
    folder: waiting.folder,
    manifest: checked.manifest,
    filesDir: checked.manifest.hasFilesFolder ? filesDir : null,
    retention: options.retention,
  });
}
