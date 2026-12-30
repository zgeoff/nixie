import { LOOP_KINDS } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickAudienceClear } from './pick-audience-clear.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import { pickWords } from './pick-words.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeNews } from './write-news.ts';

// No message to answer: a queued wake opens the turn.
export async function writeWakeTurn(run: StepRun): Promise<Moved> {
  const wakes = collectPendingWakes(run.allRecords);

  if (wakes.length === 0) {
    return 'wait';
  }

  const definitions = await run.readDefinitions();

  const turnID = await run.ctx.write(async (tx) => {
    if (run.thread.step.isInterrupted()) {
      return null;
    }

    const id = tx.newID();

    const audience = await run.thread.readAudience?.(tx.wired);

    await writeNews(tx, run, { turnID: id, messages: [], unread: [], audience }, definitions);

    const opened = await tx.readPayloads(wakes.map((wake) => wake.eventID));

    for (const wake of wakes) {
      const words = pickWords(LOOP_KINDS.wake, opened.get(wake.eventID));

      await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
        clear: {
          turnID: id,
          wake: true,
          key: wake.key,
          ...pickTurnScope(run.thread),
          ...(wake === wakes[0] ? pickAudienceClear(audience) : {}),
        },
        payload: { text: words?.text ?? '' },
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
