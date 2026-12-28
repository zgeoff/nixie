import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope, TurnState } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';

// Where the thread's newest turn stands, or null when it never had one.
export async function readTurnState(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<TurnState | null> {
  const row = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('kind', 'in', [LOOP_KINDS.input, LOOP_KINDS.turnEnded])
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const newest = row === undefined ? null : parseLoopRecord(row);

  if (newest === null) {
    return null;
  }

  if (newest.kind === 'turn-ended') {
    if (newest.silent) {
      return 'silent';
    }

    return newest.outcome === 'interrupted' ? 'interrupted' : 'over';
  }

  const lastRow = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const last = lastRow === undefined ? null : parseLoopRecord(lastRow);

  if (last?.kind !== 'request-started') {
    return 'open';
  }

  return last.purpose === 'compaction' ? 'summing-up' : 'asking';
}
