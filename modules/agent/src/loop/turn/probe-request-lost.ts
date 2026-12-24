import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { readHasLostWords } from './read-has-lost-words.ts';
import type { SentIDs, StepRun } from './types.ts';

// Whether something that a request holds was forgotten since the step read it: a record's words, or a file
// whose picture or name it shows. Ask in the transaction that sends the request or keeps what it came to,
// since no record of the thread copies either for a forget to erase.
export async function probeRequestLost(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  sentIDs: SentIDs,
): Promise<boolean> {
  const hasLostWords = await readHasLostWords(tx, run, sentIDs.records);

  return hasLostWords || probeFilesGone(tx, run, sentIDs.files);
}

async function probeFilesGone(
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
