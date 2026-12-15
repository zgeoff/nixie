import { createHash } from 'node:crypto';
import type { LogRecord } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import type { InboxImage, InboxMessage } from '@heynixie/wire/guest';
import type { InputBlock, InputMessage } from '@heynixie/wire/loop';
import { renderSystemMessage } from '@heynixie/wire/text';
import { renderHeldMessages } from '../held/render-held-messages';
import { isClockOnly } from '../inbox/is-clock-only';
import { makeGapReader } from '../inbox/make-gap-reader';
import { readWaitPreamble } from '../inbox/read-wait-preamble';
import { formatMessageTime } from '../message/format-message-time';
import { readSessionTurn } from '../session/read-session-turn';
import { collectRecordSources } from '../step/collect-record-sources';
import { pickWaitTelling } from '../turn/pick-wait-telling';
import { renderStateBlock } from '../turn/read-opening';
import { readTurnBatch } from '../turn/read-turn-batch';
import { readTurnNoteRange } from '../turn/read-turn-note-range';
import type { ImageTally, MemoryRef, SessionStart, SessionStep } from '../types';

interface LoopTurnMarks {
  readonly pinnedCore: readonly MemoryRef[];
  readonly retrieved: readonly MemoryRef[];
  readonly invalidatedThrough: number;
  readonly memoryNotedThrough?: number;
  readonly waitNoticesTold?: readonly number[];
}

export interface LoopTurnInput {
  readonly sources: readonly RuleSource[];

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

export interface OpeningRead {
  readonly surroundingsVersion: number | undefined;

  // the images of the inputs that a rebuild carried onto the transcript
  readonly carriedImages?: ImageTally;
}

// The preamble blocks join the first message, as in the older step. The read takes messages up to
// the image limit and always the first. A message whose images alone pass the limit keeps its
// markers and a notice, and sends none of its images.
export async function readLoopTurnInput(
  step: SessionStep,
  unread: readonly LogRecord[],
  start: SessionStart | null,
  opening: OpeningRead,
): Promise<LoopTurnInput> {
  const surroundingsVersion = opening.surroundingsVersion;
  const carriedImages = opening.carriedImages;
  const run = step.run;
  const times = { defaultZone: run.defaultZone, now: new Date(run.context.clock.now()) };
  const view = { messaging: run.messaging, wake: step.input.wake };
  const loop = run.loop;

  const turn = await readSessionTurn(
    { ...step, input: { ...step.input, inbox: unread }, marks: pickTurnMarks(step, start) },
    start,
  );

  const batch = await readTurnBatch(run.context, unread, {
    times,
    view,
    imageBudget: loop.images,

    // countTextTokens counts 4 characters to a token
    maxResultChars: run.compaction.toolResultTokens * 4,
    ...(carriedImages === undefined ? {} : { carriedImages }),
    ...(run.frame.kind === 'conversation' ? { gaps: makeGapReader(run.context) } : {}),
    isOversizedLeftOut: true,
    toldWaitNotices: step.toldWaitNotices,
    surroundingsVersion: surroundingsVersion ?? 0,
    ...(run.inStepActions === undefined ? {} : { replies: run.inStepActions.replies }),
  });

  if (isClockOnly(unread)) {
    const range = await readTurnNoteRange(run.context.log);

    return {
      sources: collectRecordSources(batch.records),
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

  // A wait notice that the opening told is read. Acknowledge it now if nothing unread precedes it.
  const told = new Set(waits.map((record) => record.sequence));
  const read = new Set(sent);

  for (const record of unread) {
    if (told.has(record.sequence)) {
      read.add(record.sequence);
    }

    if (!read.has(record.sequence)) {
      break;
    }
  }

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
    sources: [...collectRecordSources(batch.records), ...(note?.sources ?? [])],
    messages: messages.map((message) => ({ role: 'user', content: toInputBlocks(message) })),
    images: images.map((image) => Uint8Array.fromBase64(image.data)),
    markers: images.map((image, place) => ({ place, text: image.marker })),
    read: [...read],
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
