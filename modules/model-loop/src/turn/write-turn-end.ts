import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { isOmittedTurn } from './is-omitted-turn.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import type { TurnEnd } from './pick-step.ts';
import { renderTurnFailure } from './render-turn-failure.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';
import { writeReply } from './write-reply.ts';

// A failed turn tells the owner why, in the same transaction as its end, so the notice comes once.
export async function writeTurnEnd(run: StepRun, turnID: string, end: TurnEnd): Promise<void> {
  const threadID = run.thread.threadID;
  const isSilent = end.outcome === 'finished' && end.silent === true;

  await run.ctx.write(async (tx) => {
    if (end.outcome === 'failed') {
      await writeReply(tx, run.thread, {
        key: `${turnID}:failed`,
        text: renderTurnFailure(end.reason),
        final: true,
      });
    }

    await appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
      clear: {
        turnID,
        outcome: end.outcome,
        ...(end.outcome === 'failed' ? { reason: end.reason.kind } : {}),
        ...(isSilent ? { silent: true } : {}),
        ...(isSilent && isOmittedTurn(run.records, turnID) ? { omitted: true } : {}),
      },
      payload: {},
    });

    await run.thread.turnEnded?.(tx.wired, {
      turnID,
      outcome: end.outcome,
      ...pickOpenedScope(run.records, turnID),
    });
  });

  sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: end.outcome });
}
