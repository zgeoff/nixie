import { match } from 'ts-pattern';
import { LOOP_KINDS } from '../constants.ts';
import { collectPendingWakes } from '../state/collect-pending-wakes.ts';
import type { LoopRecord } from '../state/types.ts';
import type { HoldState, ThreadMessage } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { sendUpdate } from './send-update.ts';
import type { Moved, StepRun } from './types.ts';

const PAGE_LIMIT = 100;

// Opens one turn with the new messages after the cursor and each held call the owner decided, or
// else with the queued wakes: a wake beside a message or a decision is dropped. The assistant's own
// replies stay behind the cursor, so the next read pages past them again.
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
  const settled = readSettled(run);

  if (inputs.length === 0 && settled.length === 0) {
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

    for (const decision of settled) {
      appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.settled, {
        open: {
          turnID,
          callID: decision.callID,
          holdID: decision.holdID,
          state: decision.state.kind,
          ...(decision.state.kind === 'approved' ? { outcome: decision.state.outcome } : {}),
        },
        payload: { text: renderSettled(decision) },
      });
    }

    if (last !== undefined && inputs.at(-1)?.messageID !== last.messageID) {
      appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.cursor, {
        open: { messageID: last.messageID },
        payload: {},
      });
    }
  });

  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });

  return 'continue';
}

type Resolved = Exclude<HoldState, { kind: 'pending' } | { kind: 'unavailable' }>;

interface Settled {
  readonly callID: string;
  readonly holdID: string;
  readonly operation: string;
  readonly state: Resolved;
}

function readSettled(run: StepRun): Settled[] {
  const readHold = run.runtime.readHold;

  if (readHold === null) {
    return [];
  }

  const delivered = new Set(
    run.records.flatMap((record) => (record.kind === 'settled' ? [record.holdID] : [])),
  );

  return run.records.flatMap((record) => {
    if (record.kind !== 'call-ended' || record.holdID === null || delivered.has(record.holdID)) {
      return [];
    }

    const state = readHold(record.holdID);

    if (state.kind === 'pending' || state.kind === 'unavailable') {
      return [];
    }

    return [
      {
        callID: record.callID,
        holdID: record.holdID,
        operation: getOperation(run.records, record.callID),
        state,
      },
    ];
  });
}

function getOperation(records: readonly LoopRecord[], callID: string): string {
  const started = records.findLast(
    (record) => record.kind === 'call-started' && record.callID === callID,
  );

  return started?.kind === 'call-started' ? started.operation : 'a tool';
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

function renderSettled(decision: Settled): string {
  const call = `Your call to ${decision.operation} that waited for the owner`;

  return match(decision.state)
    .with({ kind: 'approved', outcome: 'done' }, () => `${call} was approved, and it ran.`)
    .with(
      { kind: 'approved', outcome: 'failed' },
      () => `${call} was approved, but it failed when it ran.`,
    )
    .with(
      { kind: 'approved', outcome: 'invalid' },
      () => `${call} was approved, but its input was refused when it ran.`,
    )
    .with(
      { kind: 'approved', outcome: 'denied' },
      () => `${call} was approved, but the owner's rules now refuse it, so it did not run.`,
    )
    .with({ kind: 'rejected' }, () => `${call} was rejected by the owner, so it did not run.`)
    .with(
      { kind: 'withdrawn' },
      () =>
        `${call} no longer waits: it was withdrawn before the owner decided, so it did not run.`,
    )
    .exhaustive();
}
