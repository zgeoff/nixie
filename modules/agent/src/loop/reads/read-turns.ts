import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { dropErasedTranscript } from '../state/drop-erased-transcript.ts';
import { parseLoopRecord } from '../state/parse-loop-record.ts';
import { collectSummaryFailures } from '../turn/collect-summary-failures.ts';
import type { LoopScope } from '../types.ts';
import { collectTurns } from './collect-turns.ts';
import type { TurnView } from './types.ts';

export interface TurnsRequest {
  readonly threadID: string;
  readonly sinceMs: number;

  // Left out, the read goes on to the turn that is open now.
  readonly untilMs?: number;
}

const MOST_TURNS = 200;

// The turns that ended after a time, began at it or are still open, and that began before another,
// oldest first, and the newest 200 at most. So of two stretches that meet at a time, a turn that both
// began and ended there is in the later one. It opens no payload.
export async function readTurns(
  tx: ReadTx<LoopScope>,
  request: TurnsRequest,
): Promise<readonly TurnView[]> {
  const endSeq = await readEndSeq(tx, request);
  const startSeq = await readStartSeq(tx, request, endSeq);

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', request.threadID)
    .where('seq', '>', startSeq)
    .where('seq', '<=', endSeq)
    .orderBy('seq')
    .execute();

  const records = dropErasedTranscript(rows.map((row) => parseLoopRecord(row)));

  const failedBefore = await readFailedBefore(tx, request.threadID, startSeq);

  const turns = collectTurns(records, failedBefore);

  return turns
    .filter(
      (turn) =>
        (turn.endedAtMs === null ||
          turn.endedAtMs > request.sinceMs ||
          turn.startedAtMs >= request.sinceMs) &&
        (request.untilMs === undefined || turn.startedAtMs < request.untilMs),
    )
    .slice(-MOST_TURNS);
}

// The end of the turn that ran at the later time, since one that began before it may have ended after.
async function readEndSeq(tx: ReadTx<LoopScope>, request: TurnsRequest): Promise<number> {
  if (request.untilMs === undefined) {
    return Number.MAX_SAFE_INTEGER;
  }

  const end = await tx.db
    .selectFrom('agent_records')
    .select('seq')
    .where('thread_id', '=', request.threadID)
    .where('kind', '=', LOOP_KINDS.turnEnded)
    .where('at_ms', '>=', request.untilMs)
    .orderBy('seq')
    .limit(1)
    .executeTakeFirst();

  return end?.seq ?? Number.MAX_SAFE_INTEGER;
}

// The end of the last turn that the read can leave out unread: the newest one that ended before the
// time, or the one just before the newest 200.
async function readStartSeq(
  tx: ReadTx<LoopScope>,
  request: TurnsRequest,
  endSeq: number,
): Promise<number> {
  const ends = await tx.db
    .selectFrom('agent_records')
    .select(['seq', 'at_ms'])
    .where('thread_id', '=', request.threadID)
    .where('kind', '=', LOOP_KINDS.turnEnded)
    .where('seq', '<', endSeq)
    .orderBy('seq', 'desc')
    .limit(MOST_TURNS + 1)
    .execute();

  return ends.find((end, index) => end.at_ms < request.sinceMs || index === MOST_TURNS)?.seq ?? 0;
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

  return collectSummaryFailures(rows.map((row) => parseLoopRecord(row))).length;
}
