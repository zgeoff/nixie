import type { PartReport, ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import type { LoopScope } from '../types.ts';
import { pickTurnsReport } from './pick-turns-report.ts';

export interface TurnsWatch {
  readonly watchedThreadID: string;

  // The threads whose turn is open, which a restart learns as each turn goes on. A turn that gave up
  // says so in its own thread.
  readonly openThreadIDs: Iterable<string>;
  readonly failureLimit: number;
}

// The first thread whose turns get no answers, the watched one before any other, or ready when all do.
export async function readTurnsReport(
  tx: ReadTx<LoopScope>,
  watch: TurnsWatch,
): Promise<PartReport> {
  for (const threadID of new Set([watch.watchedThreadID, ...watch.openThreadIDs])) {
    const records = await readRecordsSince(tx, threadID, LOOP_KINDS.message);

    const name = threadID === watch.watchedThreadID ? 'the conversation' : 'another thread';
    const report = pickTurnsReport(records, watch.failureLimit, name);

    if (!report.isReady) {
      return report;
    }
  }

  return { isReady: true };
}
