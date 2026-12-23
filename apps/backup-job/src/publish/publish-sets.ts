import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Receipt } from '@heynixie/backup-set';
import type { Repositories, Retention } from '../types.ts';
import { writeTextWhole } from '../utils/write-text-whole.ts';
import { listWaitingSets } from './list-waiting-sets.ts';
import type { WaitingSet } from './list-waiting-sets.ts';
import { publishSet } from './publish-set.ts';
import { readCheckedSet } from './read-checked-set.ts';
import { readFloor } from './read-floor.ts';

export interface PublishOptions {
  readonly backupDir: string;
  readonly filesDir: string | null;
  readonly retention: Retention;
}

// Ships each set that waits above the floor, and leaves a receipt in each. Resolves to the receipts.
export async function publishSets(
  repositories: Repositories,
  options: PublishOptions,
): Promise<readonly Receipt[]> {
  const receipts: Receipt[] = [];

  const waiting = await listWaitingSets(options.backupDir);

  for (const set of waiting) {
    const readIsWithdrawn = async () => set.set <= (await readFloor(options.backupDir));

    const isWithdrawn = await readIsWithdrawn();

    const receipt = isWithdrawn
      ? null
      : await publishWaitingSet(repositories, set, { ...options, readIsWithdrawn });

    if (receipt !== null) {
      await writeTextWhole(join(set.folder, SET_FILES.receipt), JSON.stringify(receipt));

      receipts.push(receipt);
    }
  }

  return receipts;
}

async function publishWaitingSet(
  repositories: Repositories,
  waiting: WaitingSet,
  options: PublishOptions & { readonly readIsWithdrawn: () => Promise<boolean> },
): Promise<Receipt | null> {
  const checked = await readCheckedSet(waiting);

  return checked.kind === 'broken'
    ? { format: 1, set: waiting.set, outcome: 'failed', failure: checked.failure }
    : publishSet(repositories, {
        folder: waiting.folder,
        manifest: checked.manifest,
        filesDir: options.filesDir,
        retention: options.retention,
        readIsWithdrawn: options.readIsWithdrawn,
      });
}
