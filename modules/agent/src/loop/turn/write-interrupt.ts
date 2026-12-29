import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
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
  post?: SubjectRef,
): Promise<boolean> {
  const records = await readRecordsSince(tx, threadID, LOOP_KINDS.turnEnded);

  const turn = collectOpenTurn(records);

  if (turn === null) {
    return false;
  }

  if (post !== undefined) {
    const started = turn.records.findLast((record) => record.kind === 'tool-use-started');

    const ended = turn.records.findLast(
      (record) =>
        record.kind === 'tool-use-ended' &&
        record.toolUseID === started?.toolUseID &&
        record.seq > (started?.seq ?? 0),
    );

    if (
      started !== undefined &&
      (ended?.kind !== 'tool-use-ended' || ended.outcome === 'stopped')
    ) {
      return false;
    }

    if (turn.records.some((record) => record.kind === 'tool-use-ended' && record.endsTurn)) {
      return false;
    }
  }

  if (!turn.records.some((record) => record.kind === 'interrupt')) {
    await appendLoopEvent(tx, threadID, LOOP_KINDS.interrupt, {
      clear: { turnID: turn.turnID, ...(post === undefined ? {} : { post: { ...post } }) },
      payload: {},
    });
  }

  const running = active.get(threadID);

  tx.afterCommit(() => running?.abort());

  return true;
}
