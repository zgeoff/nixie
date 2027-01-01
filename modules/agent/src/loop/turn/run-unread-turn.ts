import { EVENTS_TYPE } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { pickTurnGaps } from './pick-turn-gaps.ts';
import { pickTurnRoom } from './pick-turn-room.ts';
import { pickUnread } from './pick-unread.ts';
import { readFittingFiles } from './read-fitting-files.ts';
import { readIsHeartbeatDue } from './read-is-heartbeat-due.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';
import { writeWakeTurn } from './write-wake-turn.ts';

// Open the turn with the messages the step read, the queued wakes or a heartbeat that is due.
export async function runUnreadTurn(run: StepRun): Promise<Moved> {
  const step = run.thread.step;

  const unread = await step.readUnread();

  if (unread.length === 0) {
    return writeWakeTurn(run);
  }

  const files = await readFittingFiles(run, unread, {
    held: { count: 0, bytes: 0 },
    isOpening: true,
  });

  const definitions = await run.readDefinitions();

  const opened = await run.ctx.write(async (tx) => {
    if (step.isInterrupted()) {
      return { kind: 'none' } as const;
    }

    // A due heartbeat wakes the thread to read what waits, so the turn opens with those messages.
    const isBeatDue = await readIsHeartbeatDue(tx, run.thread, run.allRecords);

    const plan = pickUnread(unread, {
      nowMs: run.ctx.atMs,
      hasPendingWake: isBeatDue || collectPendingWakes(run.allRecords).length > 0,
      leftBeforeSeq: pickTurnRoom(run.allRecords).leftBeforeSeq,
      fittingIDs: files.fittingIDs,
    });

    if (plan.kind === 'take') {
      await step.take(tx.wired, plan.messages);
    }

    if (plan.kind !== 'open') {
      return { kind: 'none' } as const;
    }

    const batch = plan.batch;

    await step.take(tx.wired, batch.messages);

    const id = tx.newID();

    const opening = batch.messages.find(
      (message) => message.text !== null && message.messageType !== EVENTS_TYPE,
    );

    const audience = await run.thread.readAudience?.(tx.wired);

    await writeNews(
      tx,
      run,
      { turnID: id, messages: batch.messages, unread, audience },
      definitions,
    );

    const gaps = pickTurnGaps(run.allRecords, opening, tx.nowMs);

    await writeInputs(tx, run.thread, {
      ...(audience === undefined || audience === null ? {} : { audience }),
      turnID: id,
      ...batch,
      gaps,
      zone: run.runtime.timeZone,
      kept: files.kept,
    });

    return { kind: 'opened', turnID: id } as const;
  });

  if (opened.kind === 'none') {
    return writeWakeTurn(run);
  }

  sendUpdate(run.runtime, {
    kind: 'turn-started',
    threadID: run.thread.threadID,
    turnID: opened.turnID,
  });

  return 'continue';
}
