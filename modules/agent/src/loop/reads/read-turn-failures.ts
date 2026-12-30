import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { parseLoopRecord } from '../state/parse-loop-record.ts';
import type { LoopScope } from '../types.ts';
import type { TurnFailureEntry, TurnFailureQuery } from './types.ts';

// Reads failure reasons on an authorized inbox without opening any request or tool payload.
export async function readTurnFailures(
  tx: ReadTx<LoopScope>,
  query: TurnFailureQuery,
): Promise<readonly TurnFailureEntry[]> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', query.threadID)
    .where('kind', '=', LOOP_KINDS.turnEnded)
    .where('seq', '>=', query.fromSeq)
    .where('seq', '<=', query.toSeq)
    .orderBy('seq')
    .execute();

  return rows
    .map((row) => parseLoopRecord(row))
    .flatMap((record) =>
      record.kind === 'turn-ended' && record.outcome === 'failed'
        ? [
            {
              turnID: record.turnID,
              seq: record.seq,
              atMs: record.atMs,
              reason: record.reason ?? null,
            },
          ]
        : [],
    );
}
