import type { PartIssue, PartReport, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import type { LoopScope } from '../types.ts';
import { pickGaveUpText } from './pick-gave-up-text.ts';
import { pickKeptFailingText } from './pick-kept-failing-text.ts';
import { readGaveUpThreads } from './read-gave-up-threads.ts';

interface TurnsWatch {
  // The threads whose turn is open and reaches for its model, which a restart learns as each turn goes
  // on. A turn that waits for its provider is not one of them.
  readonly openThreadIDs: Iterable<string>;
  readonly failureLimit: number;
}

// Each thread whose open turn keeps failing, and each whose latest turn gave up.
export async function readTurnsReport(
  tx: ReadTx<LoopScope>,
  watch: TurnsWatch,
): Promise<PartReport> {
  const issues: PartIssue[] = [];

  const ended = await readGaveUpThreads(tx);

  const gaveUp = new Set(ended);
  const watched = new Set([...gaveUp, ...watch.openThreadIDs]);

  for (const threadID of watched) {
    const cause = await tx.readCauseState([{ type: THREAD_SUBJECT_TYPE, id: threadID }]);

    // The thread's agent is gone, so no answer can ever follow its failures.
    if (cause.stopped !== null) {
      continue;
    }

    const records = await readRecordsSince(tx, threadID, LOOP_KINDS.message);

    const isGivenUp = gaveUp.has(threadID);

    const text = isGivenUp
      ? pickGaveUpText(records)
      : pickKeptFailingText(records, watch.failureLimit);

    if (text !== null) {
      issues.push({ key: threadID, text, needsUser: isGivenUp, threadID });
    }
  }

  const [first, ...rest] = issues;

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}
