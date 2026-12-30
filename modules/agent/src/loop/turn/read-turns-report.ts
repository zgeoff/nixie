import type { PartReport, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import type { LoopScope } from '../types.ts';
import { pickTurnsReport } from './pick-turns-report.ts';

interface TurnsWatch {
  readonly watchedThreadID: string;

  // The threads whose turn is open, which a restart learns as each turn goes on.
  readonly openThreadIDs: Iterable<string>;
  readonly failureLimit: number;
}

export async function readTurnsReport(
  tx: ReadTx<LoopScope>,
  watch: TurnsWatch,
): Promise<PartReport> {
  for (const threadID of new Set([watch.watchedThreadID, ...watch.openThreadIDs])) {
    const cause = await tx.readCauseState([{ type: THREAD_SUBJECT_TYPE, id: threadID }]);

    // The thread's agent is gone, so no answer can ever follow its failures.
    if (cause.stopped !== null) {
      continue;
    }

    const isWatched = threadID === watch.watchedThreadID;
    const name = isWatched ? 'the conversation' : 'another thread';

    const records = await readRecordsSince(tx, threadID, LOOP_KINDS.message);

    // Another thread shows a turn that gave up itself, so only its open turn counts here.
    const endedAt = isWatched
      ? -1
      : records.findLastIndex((record) => record.kind === 'turn-ended');

    const report = pickTurnsReport(records.slice(endedAt + 1), watch.failureLimit, name);

    if (!report.isReady) {
      return report;
    }
  }

  return { isReady: true };
}
