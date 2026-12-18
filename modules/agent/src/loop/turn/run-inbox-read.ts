import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { JsonObject, WiredTx, WriteTx } from '@heynixie/kernel';
import type { Thread, ThreadMessage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readNamedFiles } from '../pictures/read-named-files.ts';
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
  const inbox = run.thread.inbox;

  if (inbox !== undefined) {
    return runUnreadTurn(run, inbox);
  }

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

  const named = await readMessageFiles(run, inputs);
  const turnID = await run.ctx.write((tx) => writeMessageTurn(tx, run, named, messages.at(-1)));

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}

type Inbox = NonNullable<Thread['inbox']>;

// Takes what no turn has read and opens a turn with it, in one transaction, so a crash keeps both or
// neither. Messages with nothing left to read, such as forgotten ones, are taken and open none.
async function runUnreadTurn(run: StepRun, inbox: Inbox): Promise<Moved> {
  const unread = await inbox.read();

  const readable = unread.filter((message) => message.text !== null);

  const inputs = await readMessageFiles(run, readable);

  const opened = await run.ctx.write(async (tx) => {
    await takeAll(inbox, tx.wired, unread);

    return inputs.length === 0 ? null : writeMessageTurn(tx, run, inputs, readable.at(-1));
  });

  if (opened === null) {
    return writeWakeTurn(run);
  }

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID: opened });

  return 'continue';
}

// A message with what its record keeps of each file it names.
interface FiledMessage {
  readonly message: ThreadMessage;
  readonly files: readonly JsonObject[];
  readonly pictures: readonly JsonObject[];
}

interface FileReading extends Pick<StepRun, 'thread'> {
  readonly runtime: Pick<StepRun['runtime'], 'files'>;
}

// Read before the transaction that takes the messages, since the files service reads for itself.
async function readMessageFiles(
  run: FileReading,
  messages: readonly ThreadMessage[],
): Promise<readonly FiledMessage[]> {
  const files = run.runtime.files;
  const threadID = run.thread.threadID;
  const filed: FiledMessage[] = [];

  for (const message of messages) {
    filed.push({
      message,
      files: await readNamedFiles(files, threadID, message.files),
      pictures: await readNamedFiles(files, threadID, message.pictures),
    });
  }

  return filed;
}

async function takeAll(
  inbox: Inbox,
  wired: WiredTx,
  unread: readonly ThreadMessage[],
): Promise<void> {
  if (unread.length > 0) {
    await inbox.take(
      wired,
      unread.map((message) => message.messageID),
    );
  }
}

async function writeMessageTurn(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  inputs: readonly FiledMessage[],
  last: ThreadMessage | undefined,
): Promise<string> {
  const turnID = tx.newID();

  await writeInputs(tx, run, turnID, inputs);

  if (last !== undefined && inputs.at(-1)?.message.messageID !== last.messageID) {
    await writeCursor(tx, run, last.messageID);
  }

  return turnID;
}

async function writeInputs(
  tx: WriteTx<LoopScope>,
  run: Pick<StepRun, 'thread'>,
  turnID: string,
  inputs: readonly FiledMessage[],
): Promise<void> {
  for (const input of inputs) {
    const message = input.message;
    const files = input.files;
    const pictures = input.pictures;
    const fileIDs = [...files, ...pictures].map((file) => String(file['id']));

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.input, {
      clear: {
        turnID,
        messageID: message.messageID,
        source: { type: message.source.type, id: message.source.id },
        sentAtMs: message.atMs,
        ...pickMessageTags(message),
        ...pickMessageMarks(message),
        ...(fileIDs.length === 0 ? {} : { fileIDs }),
        ...pickTurnScope(run.thread),
      },
      payload: {
        text: message.text ?? '',
        ...(files.length === 0 ? {} : { files: [...files] }),
        ...(pictures.length === 0 ? {} : { pictures: [...pictures] }),
        from: message.from,
        ...(message.sender === undefined ? {} : { sender: message.sender }),
        ...(message.sessionLabel === undefined ? {} : { sessionLabel: message.sessionLabel }),
        ...(message.zone === undefined ? {} : { zone: message.zone }),
        ...(message.pasted === undefined ? {} : { pasted: toPlainSpans(message.pasted) }),
      },
      references: [
        { role: 'copies', target: message.source },

        // A late result expires, and the transcript's copy of its message with it.
        { role: 'quotes', target: message.source },
        ...fileIDs.map((id) => ({ role: 'copies', target: { type: FILE_SUBJECT_TYPE, id } })),
      ],
    });
  }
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

// Adds what came during an open turn to it. Returns whether anything did.
export async function runJoin(
  run: FileReading & Pick<StepRun, 'ctx'>,
  turnID: string,
): Promise<boolean> {
  const inbox = run.thread.inbox;

  if (inbox === undefined) {
    return false;
  }

  const unread = await inbox.read();

  if (unread.length === 0) {
    return false;
  }

  const inputs = await readMessageFiles(
    run,
    unread.filter((message) => message.text !== null),
  );

  return run.ctx.write(async (tx) => {
    await takeAll(inbox, tx.wired, unread);
    await writeInputs(tx, run, turnID, inputs);

    return inputs.length > 0;
  });
}
