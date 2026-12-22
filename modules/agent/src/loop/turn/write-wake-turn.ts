import { LOOP_KINDS } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';

// No message to answer: a queued wake opens the turn.
export async function writeWakeTurn(run: StepRun): Promise<Moved> {
  const wakes = collectPendingWakes(run.allRecords);

  if (wakes.length === 0) {
    return 'wait';
  }

  const turnID = await run.ctx.write(async (tx) => {
    if (run.thread.step.isInterrupted()) {
      return null;
    }

    const id = tx.newID();

    const opened = await tx.readPayloads(wakes.map((wake) => wake.eventID));

    for (const wake of wakes) {
      const payload = opened.get(wake.eventID);
      const text = payload?.kind === 'present' ? payload.payload['text'] : undefined;

      await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
        clear: { turnID: id, wake: true, key: wake.key, ...pickTurnScope(run.thread) },
        payload: { text: typeof text === 'string' ? text : '' },
      });
    }

    return id;
  });

  if (turnID === null) {
    return 'wait';
  }

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}
