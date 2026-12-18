import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectOpenTurn } from './pick-step.ts';

// Ends the thread's open turn, and returns false when it has none. The record holds even across a
// restart, and the abort after the commit cuts a request already streaming. A request whose answer
// committed first keeps it.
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

  const isRecorded = turn.records.some(
    (record) => record.kind === 'interrupt' && record.turnID === turn.turnID,
  );

  if (!isRecorded) {
    await appendLoopEvent(tx, threadID, LOOP_KINDS.interrupt, {
      clear: { turnID: turn.turnID },
      payload: {},
    });
  }

  tx.afterCommit(() => {
    active.get(threadID)?.abort();
  });

  return true;
}
