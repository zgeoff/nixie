import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectOpenTurn } from './pick-step.ts';

// Records that the thread's open turn ends, and returns false when no turn is open. The record holds
// even across a restart, and the abort after the commit cuts a request already streaming. A request
// whose answer committed first keeps it.
export async function writeInterrupt(
  tx: WriteTx<LoopScope>,
  active: ReadonlyMap<string, AbortController>,
  threadID: string,
): Promise<boolean> {
  const records = await readThreadRecords(tx, threadID);

  const turn = collectOpenTurn(records);

  if (turn === null) {
    return false;
  }

  if (!turn.records.some((record) => record.kind === 'interrupt')) {
    await appendLoopEvent(tx, threadID, LOOP_KINDS.interrupt, {
      clear: { turnID: turn.turnID },
      copies: [],
      payload: {},
    });
  }

  tx.afterCommit(() => {
    active.get(threadID)?.abort();
  });

  return true;
}
