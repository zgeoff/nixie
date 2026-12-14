import { createHash } from 'node:crypto';
import type { LogRecord } from '@heynixie/log/records';
import type { InboxImage, InboxMessage } from '@heynixie/wire/guest';
import type { InputBlock, InputMessage } from '@heynixie/wire/loop';
import { renderSystemMessage } from '@heynixie/wire/text';
import invariant from 'tiny-invariant';
import { renderHeldMessages } from '../held/render-held-messages';
import { isClockOnly } from '../inbox/is-clock-only';
import { readWaitPreamble } from '../inbox/read-wait-preamble';
import { formatMessageTime } from '../message/format-message-time';
import type { OpeningRecord } from '../session/read-session-opening';
import { readSessionTurn } from '../session/read-session-turn';
import { pickWaitTelling } from '../turn/pick-wait-telling';
import { readTurnBatch } from '../turn/read-turn-batch';
import { readTurnNoteRange } from '../turn/read-turn-note-range';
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
  readonly surroundingsVersion?: number | undefined;

  // the text of a compaction's summary, which the opening holds in place of recent turns
  readonly summary?: string;
}

export interface LoopTurnInput {
  // the opening's blocks and its record, when the step opens a transcript
  readonly opening: { readonly blocks: readonly string[]; readonly record: OpeningRecord } | null;

  // the user messages of the inbox input, with the preamble joined to the first
  readonly messages: readonly InputMessage[];

  // the bytes of each image the messages hold, in the order of their image blocks
  readonly images: readonly Uint8Array<ArrayBuffer>[];

  // the marker the host wrote beside each of those images, by the image's place among them
  readonly markers: readonly { readonly place: number; readonly text: string }[];

  // the inbox records those messages render, the silent ones included
  readonly read: readonly number[];
  readonly marks: LoopTurnMarks;
}

// an inbox message as the input renders it, or the preamble alone
type RenderedMessage = Pick<InboxMessage, 'text' | 'images'>;

// The preamble blocks join the first message, as in the older step. The read takes messages up to
// the image limit and always the first. A message whose images alone pass the limit keeps its
// markers and a notice, and sends none of its images.
export async function readLoopTurnInput(
  step: SessionStep,
  unread: readonly LogRecord[],
  plan: TurnInputPlan,
): Promise<LoopTurnInput> {
  const run = step.run;
  const times = { defaultZone: run.defaultZone, now: new Date(run.context.clock.now()) };
  const view = { messaging: run.messaging, wake: step.input.wake };
  const start = plan.start;
  const loop = run.loop;

  invariant(loop !== undefined, 'the loop step reads its input on a run with the loop harness');

  const turn = await readSessionTurn(
    { ...step, input: { ...step.input, inbox: unread }, marks: pickTurnMarks(step, start) },
    start,
  );

  const opening =
    start === null || !plan.isOpening ? null : await readOpening(turn, start, times, plan.summary);

  const batch = await readTurnBatch(run.context, unread, {
    times,
    view,
    imageBudget: loop.images,
    isOversizedLeftOut: true,
    toldWaitNotices: step.toldWaitNotices,
    surroundingsVersion: plan.surroundingsVersion ?? 0,
    ...(run.inStepActions === undefined ? {} : { replies: run.inStepActions.replies }),
  });

  if (isClockOnly(unread)) {
    const range = await readTurnNoteRange(run.context.log);

    return {
      opening: opening === null ? null : { blocks: opening.blocks, record: opening.record },
      messages: batch.messages.map((message) => ({
        role: 'user',
        content: [{ type: 'text', text: message.text }],
      })),
      images: [],
      markers: [],
      read: batch.records.map((record) => record.sequence),
      marks: {
        pinnedCore: start === null ? (step.marks.previousCore ?? []) : turn.context.pinnedCore,
        retrieved: [],
        invalidatedThrough: step.marks.invalidatedThrough,
        memoryNotedThrough: range.after,
      },
    };
  }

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
    await readWaitPreamble(run.context.log, waits, times),
    renderHeldMessages(batch.records, times, view),
  ].filter((block) => block !== null);

  const at = formatMessageTime(times.now, null, times);

  const leftOut = new Set(batch.leftOut);

  const [first, ...rest] = batch.messages.map((message, place) =>
    leftOut.has(place) ? renderLeftOut(message, at) : message,
  );

  const joined: readonly RenderedMessage[] =
    first === undefined
      ? [{ text: preamble.join('\n\n') }]
      : [{ ...first, text: [...preamble, first.text].join('\n\n') }, ...rest];

  const messages = joined.filter(
    (message) => message.text !== '' || (message.images ?? []).length > 0,
  );

  const images = messages.flatMap((message) => message.images ?? []);

  return {
    opening: opening === null ? null : { blocks: opening.blocks, record: opening.record },
    messages: messages.map((message) => ({ role: 'user', content: toInputBlocks(message) })),
    images: images.map((image) => Uint8Array.fromBase64(image.data)),
    markers: images.map((image, place) => ({ place, text: image.marker })),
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

// The read left out the images of a message whose images alone pass the limit. A model that reads
// only markers can believe it still sees the images, so a notice says otherwise.
function renderLeftOut(message: InboxMessage, at: string): InboxMessage {
  const { images, ...rest } = message;
  const count = images?.length ?? 0;

  const notice = renderSystemMessage({
    type: 'images',
    at,
    body: `This message held ${String(count)} images, more than one request to this model carries, so nixie left them out. You cannot see them: a marker stands where each one was.`,
  });

  return { ...rest, text: [message.text, ...collectMarkers(message), notice].join('\n') };
}

// the markers that the message's text does not hold already, as a tool's result holds its own
function collectMarkers(message: InboxMessage): readonly string[] {
  return (message.images ?? [])
    .map((image) => image.marker)
    .filter((marker) => !message.text.includes(marker));
}

// Each image follows its marker, as the inbox renders it for the older guest, unless the message's
// text holds the marker already, as an approved call's result does. The block names the image by
// the digest of its bytes, which the record holds as an attachment.
function toInputBlocks(message: RenderedMessage): InputBlock[] {
  const text: InputBlock[] = message.text === '' ? [] : [{ type: 'text', text: message.text }];

  return [
    ...text,
    ...(message.images ?? []).flatMap((image) =>
      toImageBlocks(image, message.text.includes(image.marker)),
    ),
  ];
}

function toImageBlocks(image: InboxImage, isMarkedInText: boolean): readonly InputBlock[] {
  const bytes = Uint8Array.fromBase64(image.data);

  const block: InputBlock = {
    type: 'image',
    mediaType: image.mediaType,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };

  return isMarkedInText ? [block] : [{ type: 'text', text: image.marker }, block];
}
