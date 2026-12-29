import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import type { LoopScope, WriteUpdate } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectOpenTurn } from './pick-step.ts';

export async function writeStoppedTurn(
  tx: WriteTx<LoopScope>,
  inboxID: string,
  onUpdate: WriteUpdate | undefined,
): Promise<void> {
  const records = await readRecordsSince(tx, inboxID, LOOP_KINDS.turnEnded);

  const turn = collectOpenTurn(records);

  if (turn === null) {
    return;
  }

  await appendLoopEvent(tx, inboxID, LOOP_KINDS.turnEnded, {
    clear: { turnID: turn.turnID, outcome: 'interrupted' },
    payload: {},
  });

  tx.afterCommit(() =>
    onUpdate?.({
      kind: 'turn-ended',
      threadID: inboxID,
      turnID: turn.turnID,
      outcome: 'interrupted',
    }),
  );
}
