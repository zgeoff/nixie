import type { ReadTx } from '@heynixie/kernel';
import type { TurnState } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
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

  if (newest.kind !== 'turn-ended') {
    const last = await tx.db
      .selectFrom('agent_records')
      .select('kind')
      .where('thread_id', '=', threadID)
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    return last?.kind === LOOP_KINDS.requestStarted ? 'asking' : 'open';
  }

  return newest.outcome === 'interrupted' ? 'interrupted' : 'over';
}
