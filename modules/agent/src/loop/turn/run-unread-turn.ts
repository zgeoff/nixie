import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { pickUnread } from './pick-unread.ts';
import { readCurrentWords } from './read-current-words.ts';
import { writeWakeTurn } from './run-inbox-read.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun, ThreadStep } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';

// Opens a turn with the thread's unread messages, or else with the queued wakes. Reading a message
// and keeping it as the turn's input are one commit.
export async function runUnreadTurn(run: StepRun, step: ThreadStep): Promise<Moved> {
  const unread = await step.readUnread();

  if (unread.length === 0) {
    return writeWakeTurn(run);
  }

  const turnID = await run.ctx.write(async (tx) => {
    if (step.isInterrupted()) {
      return null;
    }

    const messages = await readCurrentWords(tx, unread);

    const plan = pickUnread(messages, {
      nowMs: run.ctx.atMs,
      hasPendingWake: collectPendingWakes(run.allRecords).length > 0,
    });

    if (plan.kind !== 'leave') {
      await step.take(tx.wired, plan.messages);
    }

    if (plan.kind !== 'open') {
      return null;
    }

    const id = tx.newID();

    if (step.start !== null) {
      await writeNews(tx, run, step.start, { turnID: id, messages: plan.messages });
    }

    await writeInputs(tx, run.thread, id, plan.messages);

    return id;
  });

  if (turnID === null) {
    return writeWakeTurn(run);
  }

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}
