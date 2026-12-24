import { EVENTS_TYPE } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { isRunOver } from './is-run-over.ts';
import { pickTurnGaps } from './pick-turn-gaps.ts';
import { pickTurnRoom } from './pick-turn-room.ts';
import { pickUnread } from './pick-unread.ts';
import { readCurrentWords } from './read-current-words.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';
import { writeWakeTurn } from './write-wake-turn.ts';

// Opens a turn with the thread's oldest unread messages, or else with the queued wakes. Reading a message
// and keeping it as the turn's input are one commit.
export async function runUnreadTurn(run: StepRun): Promise<Moved> {
  const step = run.thread.step;
  const scopeID = run.thread.scopeID;

  const unread = await step.readUnread();

  if (unread.length === 0) {
    return writeWakeTurn(run);
  }

  const definitions = await run.readDefinitions();

  const opened = await run.ctx.write(async (tx) => {
    if (step.isInterrupted()) {
      return null;
    }

    const messages = await readCurrentWords(tx, unread);

    const plan = pickUnread(messages, {
      nowMs: run.ctx.atMs,
      hasPendingWake: collectPendingWakes(run.allRecords).length > 0,
      leftBeforeSeq: pickTurnRoom(run.allRecords).leftBeforeSeq,
    });

    if (plan.kind === 'take') {
      await step.take(tx.wired, plan.messages);
    }

    // No turn will end this run now, so its feature hears here that it is over.
    if (plan.kind === 'take' && scopeID !== undefined && isRunOver(run.allRecords, scopeID)) {
      await run.thread.turnEnded?.(tx.wired, { turnID: tx.newID(), outcome: 'finished', scopeID });
    }

    if (plan.kind !== 'open') {
      return null;
    }

    const batch = plan.batch;

    await step.take(tx.wired, batch.messages);

    const id = tx.newID();

    const opening = batch.messages.find(
      (message) => message.text !== null && message.messageType !== EVENTS_TYPE,
    );

    await writeNews(tx, run, { turnID: id, messages: batch.messages }, definitions);

    const gaps = step.isLasting ? pickTurnGaps(run.allRecords, opening, tx.nowMs) : {};

    await writeInputs(tx, run.thread, {
      turnID: id,
      ...batch,
      gaps,
      zone: run.runtime.timeZone,
    });

    return { turnID: id, owesTurn: plan.owesTurn };
  });

  if (opened === null) {
    return writeWakeTurn(run);
  }

  sendUpdate(run.runtime, {
    kind: 'turn-started',
    threadID: run.thread.threadID,
    turnID: opened.turnID,
  });

  return opened.owesTurn ? 'owe-turn' : 'continue';
}
