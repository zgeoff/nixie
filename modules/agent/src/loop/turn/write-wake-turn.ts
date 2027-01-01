import { LOOP_KINDS } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickAudienceClear } from './pick-audience-clear.ts';
import { pickWords } from './pick-words.ts';
import { readIsHeartbeatDue } from './read-is-heartbeat-due.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';
import { writeDueHeartbeat } from './write-due-heartbeat.ts';
import { writeNews } from './write-news.ts';

// No message to answer: a queued wake or a due heartbeat opens the turn.
export async function writeWakeTurn(run: StepRun): Promise<Moved> {
  // A read first, so a thread that nothing wakes opens no write.
  const isBeatDue = await run.ctx.read((tx) => readIsHeartbeatDue(tx, run.thread, run.allRecords));

  if (collectPendingWakes(run.allRecords).length === 0 && !isBeatDue) {
    return 'wait';
  }

  const definitions = await run.readDefinitions();

  const turnID = await run.ctx.write(async (tx) => {
    if (run.thread.step.isInterrupted()) {
      return null;
    }

    if (isBeatDue) {
      await writeDueHeartbeat(tx, run);
    }

    const records = await readThreadRecords(tx, run.thread.threadID, run.allRecords);

    const wakes = collectPendingWakes(records);

    if (wakes.length === 0) {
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
