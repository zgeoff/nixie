import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { dropErasedTranscript } from '../state/drop-erased-transcript.ts';
import { parseLoopRecord } from '../state/parse-loop-record.ts';
import { isFailedCompaction } from '../turn/is-failed-compaction.ts';
import type { LoopScope } from '../types.ts';
import { collectTurns } from './collect-turns.ts';
import type { TurnView } from './types.ts';

export interface TurnsRequest {
  readonly threadID: string;
  readonly sinceMs: number;
}

const MOST_TURNS = 200;

// The turns that ended after a time or are still open, oldest first, and the newest 200 at most. It
// opens no payload, and reads only the records since the first of those turns.
export async function readTurns(
  tx: ReadTx<LoopScope>,
  request: TurnsRequest,
): Promise<readonly TurnView[]> {
  const startSeq = await readStartSeq(tx, request);

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', request.threadID)
    .where('seq', '>', startSeq)
    .orderBy('seq')
    .execute();

  const records = dropErasedTranscript(rows.map((row) => parseLoopRecord(row)));

  const failedBefore = await readFailedBefore(tx, request.threadID, startSeq);

  const turns = collectTurns(records, failedBefore);

  return turns.slice(-MOST_TURNS);
}

// The end of the last turn that the read leaves out: the newest one that ended by the time, or the
// one just before the newest 200.
async function readStartSeq(tx: ReadTx<LoopScope>, request: TurnsRequest): Promise<number> {
  const ends = await tx.db
    .selectFrom('agent_records')
    .select(['seq', 'at_ms'])
    .where('thread_id', '=', request.threadID)
    .where('kind', '=', LOOP_KINDS.turnEnded)
    .orderBy('seq', 'desc')
    .limit(MOST_TURNS + 1)
    .execute();

  return ends.find((end, index) => end.at_ms <= request.sinceMs || index === MOST_TURNS)?.seq ?? 0;
}

async function readFailedBefore(
  tx: ReadTx<LoopScope>,
  threadID: string,
  startSeq: number,
): Promise<number> {
  const reset = await tx.db
    .selectFrom('agent_records')
    .select('seq')
    .where('thread_id', '=', threadID)
    .where('kind', 'in', [LOOP_KINDS.compacted, LOOP_KINDS.renewed, LOOP_KINDS.cleared])
    .where('seq', '<=', startSeq)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('kind', '=', LOOP_KINDS.requestEnded)
    .where('seq', '>', reset?.seq ?? 0)
    .where('seq', '<=', startSeq)
    .execute();

  return rows.filter((row) => isFailedCompaction(parseLoopRecord(row))).length;
}
