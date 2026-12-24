import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import { readHasLostWords } from './read-has-lost-words.ts';
import type { SentIDs, StepRun } from './types.ts';

// Whether something that a request holds was forgotten since the step read it: a record's words, a file
// whose picture or name it shows, or what its other words quote. Ask in the transaction that sends the
// request or keeps what it came to, since no record of the thread copies the last two for a forget to erase.
export async function probeRequestLost(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  sentIDs: SentIDs,
): Promise<boolean> {
  const hasLostWords = await readHasLostWords(tx, run, sentIDs.records);
  const hasLostQuote = await readHasForgotten(tx, sentIDs.quoted, run.forgetSeq);

  return hasLostWords || hasLostQuote || probeFilesGone(tx, run, sentIDs.files);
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
