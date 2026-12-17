import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';
import type { TurnEnd } from './pick-step.ts';
import { renderTurnFailure } from './render-turn-failure.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';
import { writeReply } from './write-reply.ts';

// A failed turn tells the owner why, in the same transaction as its end, so the notice comes once.
export function writeTurnEnd(run: StepRun, turnID: string, end: TurnEnd): void {
  const threadID = run.thread.threadID;
  const isSilent = end.outcome === 'finished' && end.silent === true;

  run.ctx.transaction((tx) => {
    if (end.outcome === 'failed') {
      writeReply(tx, run.thread, {
        key: `${turnID}:failed`,
        text: renderTurnFailure(end.reason),
        final: true,
      });
    }

    appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
      open: {
        turnID,
        outcome: end.outcome,
        ...(end.outcome === 'failed' ? { reason: end.reason.kind } : {}),
        ...(isSilent ? { silent: true } : {}),
        ...(isSilent && isOmittedTurn(run.records, turnID) ? { omitted: true } : {}),
      },
      payload: {},
    });

    run.thread.turnEnded?.(tx, { turnID, outcome: end.outcome });
  });

  sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: end.outcome });
}
