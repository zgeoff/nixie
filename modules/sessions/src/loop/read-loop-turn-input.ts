import type { LogRecord } from '@heynixie/log/records';
import type { InputMessage } from '@heynixie/wire/loop';
import { renderHeldMessages } from '../held/render-held-messages';
import { renderToldWaitNotices } from '../inbox/render-told-wait-notices';
import type { OpeningRecord } from '../session/read-session-opening';
import { readSessionTurn } from '../session/read-session-turn';
import { pickWaitTelling } from '../turn/pick-wait-telling';
import { readTurnBatch } from '../turn/read-turn-batch';
import { readOpening, renderStateBlock } from '../turn/run-planned-turn';
import type { MemoryRef, SessionStart, SessionStep } from '../types';

interface LoopTurnMarks {
  readonly pinnedCore: readonly MemoryRef[];
  readonly retrieved: readonly MemoryRef[];
  readonly invalidatedThrough: number;
  readonly memoryNotedThrough?: number;
  readonly waitNoticesTold?: readonly number[];
}

export interface TurnInputPlan {
  readonly start: SessionStart | null;

  // true to read the opening record's blocks too
  readonly isOpening: boolean;

  // the text of a compaction's summary, which the opening holds in place of recent turns
  readonly summary?: string;
}

export interface LoopTurnInput {
  // the opening's blocks and its record, when the step opens a transcript
  readonly opening: { readonly blocks: readonly string[]; readonly record: OpeningRecord } | null;

  // the user messages of the inbox input, with the preamble joined to the first
  readonly messages: readonly InputMessage[];

  // the inbox records those messages render, the silent ones included
  readonly read: readonly number[];
  readonly marks: LoopTurnMarks;
}

// The loop step drops each image, so no image budget may leave a message's text for a later turn.
const unlimitedImages = { bytes: Number.POSITIVE_INFINITY, count: Number.POSITIVE_INFINITY };

// The state block, the preamble, the turn note, the told wait notices and the held messages join
// the first message, as in the older step. Images stay out until the loop step counts them.
export async function readLoopTurnInput(
  step: SessionStep,
  unread: readonly LogRecord[],
  plan: TurnInputPlan,
): Promise<LoopTurnInput> {
  const run = step.run;
  const times = { defaultZone: run.defaultZone, now: new Date(run.context.clock.now()) };
  const view = { messaging: run.messaging, wake: step.input.wake };
  const start = plan.start;

  const turn = await readSessionTurn(
    { ...step, input: { ...step.input, inbox: unread }, marks: pickTurnMarks(step, start) },
    start,
  );

  const opening =
    start === null || !plan.isOpening ? null : await readOpening(turn, start, times, plan.summary);

  const batch = await readTurnBatch(run.context, unread, {
    times,
    view,
    imageBudget: unlimitedImages,
    toldWaitNotices: step.toldWaitNotices,
  });

  const note =
    run.readTurnNote === undefined
      ? null
      : await run.readTurnNote({ isNewSession: start !== null });

  const sent = new Set(batch.records.map((record) => record.sequence));

  const waits = pickWaitTelling(unread, sent, step.toldWaitNotices);

  const preamble = [
    ...renderStateBlock(turn, times),
    ...turn.context.preamble,
    note?.text ?? null,
    renderToldWaitNotices(waits, times),
    renderHeldMessages(batch.records, times, view),
  ].filter((block) => block !== null);

  const texts = batch.messages.map((message) => message.text);
  const [first, ...rest] = texts;

  const joined =
    first === undefined ? [preamble.join('\n\n')] : [[...preamble, first].join('\n\n'), ...rest];

  return {
    opening: opening === null ? null : { blocks: opening.blocks, record: opening.record },
    messages: joined
      .filter((text) => text !== '')
      .map((text) => ({ role: 'user', content: [{ type: 'text', text }] })),
    read: batch.records.map((record) => record.sequence),
    marks: {
      pinnedCore: turn.context.pinnedCore,
      retrieved: turn.context.retrieved,
      invalidatedThrough: step.marks.invalidatedThrough,
      ...(note === null ? {} : { memoryNotedThrough: note.throughSequence }),
      ...(waits.length === 0 ? {} : { waitNoticesTold: waits.map((record) => record.sequence) }),
    },
  };
}

// A turn that resumes a transcript reads the marks of a resumed session, whose key the loop step
// never uses, because the transcript records hold the session.
function pickTurnMarks(step: SessionStep, start: SessionStart | null): SessionStep['marks'] {
  return start !== null || step.marks.sessionKey !== null
    ? step.marks
    : { ...step.marks, sessionKey: crypto.randomUUID() };
}
