import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ThreadMessage } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';

const PAGE_LIMIT = 100;

// Pages through every message after the cursor, and opens one turn with the owner's and senders'
// messages. Only the assistant's own replies follow the cursor: the next read pages past them
// again, which costs less than a record per reply.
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
    return 'wait';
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

function findCursor(records: readonly LoopRecord[]): string | null {
  const last = records.findLast((record) => record.kind === 'input' || record.kind === 'cursor');

  return last?.kind === 'input' || last?.kind === 'cursor' ? last.messageID : null;
}
