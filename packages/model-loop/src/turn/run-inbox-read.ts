import { LOOP_KINDS } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import type { ThreadMessage } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';

const PAGE_LIMIT = 100;

// Opens one turn with the owner's and senders' messages after the cursor, or else with the queued
// wakes: a wake beside a message is dropped. Only the assistant's own replies follow the cursor,
// and the next read pages past them again, which costs less than a record per reply.
export async function runInboxRead(run: StepRun): Promise<Moved> {
  const messages: ThreadMessage[] = [];
  let after = findCursor(run.records);

  while (true) {
    const page = await run.thread.read(after, PAGE_LIMIT);

    if (page.kind === 'unavailable') {
      return 'wait';
    }

    messages.push(...page.messages);

    const last = page.messages.at(-1);

    if (last === undefined || page.messages.length < PAGE_LIMIT) {
      break;
    }

    after = last.messageID;
  }

  const inputs = messages.filter(
    (message) => message.from !== 'assistant' && message.text !== null,
  );

  const last = messages.at(-1);

  if (inputs.length === 0 || last === undefined) {
    return writeWakeTurn(run);
  }

  const turnID = crypto.randomUUID();

  run.ctx.transaction((tx) => {
    for (const message of inputs) {
      appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
        open: { turnID, messageID: message.messageID, source: { ...message.source } },
        payload: {
          text: message.text ?? '',
          from: message.from,
          ...(message.sender === undefined ? {} : { sender: message.sender }),
        },
        references: [{ role: 'copies', target: message.source }],
      });
    }

    if (inputs.at(-1)?.messageID !== last.messageID) {
      appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.cursor, {
        open: { messageID: last.messageID },
        payload: {},
      });
    }
  });

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}

function writeWakeTurn(run: StepRun): Moved {
  const wakes = collectPendingWakes(run.records);

  if (wakes.length === 0) {
    return 'wait';
  }

  const turnID = crypto.randomUUID();

  run.ctx.transaction((tx) => {
    for (const wake of wakes) {
      const opened = tx.readPayload(wake.eventID);
      const text = opened.kind === 'present' ? opened.payload['text'] : undefined;

      appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
        open: { turnID, wake: true, key: wake.key },
        payload: { text: typeof text === 'string' ? text : '' },
      });
    }
  });

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}
