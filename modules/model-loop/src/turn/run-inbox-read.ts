import type { ThreadMessage } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import { toPlainSpans } from '../render/render-typed-text.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';

const PAGE_LIMIT = 100;

// Opens one turn with the new messages after the cursor, or else with the queued wakes: a wake
// beside a message is dropped. The assistant's own replies stay behind the cursor, so the next read
// pages past them again. A held action's outcome reaches the thread as a delivered message.
export async function runInboxRead(run: StepRun): Promise<Moved> {
  const messages: ThreadMessage[] = [];
  let after = findCursor(run.records);

  while (true) {
    const pageAfter = after;

    const page = await run.ctx.write((tx) => run.thread.read(tx.wired, pageAfter, PAGE_LIMIT));

    if (page.kind === 'unavailable') {
      return 'recheck';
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

  if (inputs.length === 0) {
    return writeWakeTurn(run);
  }

  const turnID = await run.ctx.write((tx) => writeMessageTurn(tx, run, inputs, messages.at(-1)));

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}

// No message to answer: a queued wake opens the turn.
async function writeWakeTurn(run: StepRun): Promise<Moved> {
  const wakes = collectPendingWakes(run.records);

  if (wakes.length === 0) {
    return 'wait';
  }

  const turnID = await run.ctx.write(async (tx) => {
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

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}

async function writeMessageTurn(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  inputs: readonly ThreadMessage[],
  last: ThreadMessage | undefined,
): Promise<string> {
  const turnID = tx.newID();

  for (const message of inputs) {
    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
      clear: {
        turnID,
        messageID: message.messageID,
        source: { type: message.source.type, id: message.source.id },
        sentAtMs: message.atMs,
        ...pickMessageTags(message),
        ...pickMessageMarks(message),
        ...pickTurnScope(run.thread),
      },
      payload: {
        text: message.text ?? '',
        from: message.from,
        ...(message.sender === undefined ? {} : { sender: message.sender }),
        ...(message.sessionLabel === undefined ? {} : { sessionLabel: message.sessionLabel }),
        ...(message.pasted === undefined ? {} : { pasted: toPlainSpans(message.pasted) }),
      },
      references: [{ role: 'copies', target: message.source }],
    });
  }

  if (last !== undefined && inputs.at(-1)?.messageID !== last.messageID) {
    await writeCursor(tx, run, last.messageID);
  }

  return turnID;
}

// A malformed mark is dropped, never stored: the loop stores marks in the clear, and a gate treats a
// missing mark as unseen.
function pickMessageMarks(message: ThreadMessage): { marks?: string[] } {
  const marks = (message.marks ?? []).filter((mark) => pickMarkIssue([mark]) === null);

  return marks.length === 0 ? {} : { marks };
}

async function writeCursor(tx: WriteTx<LoopScope>, run: StepRun, messageID: string): Promise<void> {
  await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.cursor, {
    clear: { messageID },
    payload: {},
  });
}
