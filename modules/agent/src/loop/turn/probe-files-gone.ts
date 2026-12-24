import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import type { StepRun } from './types.ts';

// Whether any of the files, by its full ID, is one that the thread can no longer open, such as a
// forgotten one. Ask in the transaction that sends or keeps words that name them.
export async function probeFilesGone(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  fileIDs: readonly string[],
): Promise<boolean> {
  const files = run.runtime.files;

  if (files === null) {
    return false;
  }

  for (const fileID of new Set(fileIDs)) {
    const info = await files.readInfo(run.thread.threadID, fileID, tx.wired);

    if (info === null) {
      return true;
    }
  }

  return false;
}
