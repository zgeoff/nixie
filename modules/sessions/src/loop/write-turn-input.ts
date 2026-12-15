import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec, modelTranscriptOpenedCodec } from '@heynixie/models';
import { isClockOnly } from '../inbox/is-clock-only';
import type { ImageTally, SessionStart } from '../types';
import { collectNamedInbox } from './build-loop-result';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import { collectTurnRecords } from './collect-turn-records';
import { readLoopTurnInput } from './read-loop-turn-input';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';
import { writeStepRecords } from './write-step-records';

// Writes the unread inbox as one input record. A turn with no inbox input on the transcript yet,
// such as a started task's first or one whose transcript a compaction opened, gets the preamble
// alone. `start` is how the step opened the transcript, or null when it opened none.
export async function writeTurnInput(loop: LoopStep, start: SessionStart | null): Promise<void> {
  const run = loop.step.run;
  const turn = collectTurnRecords(loop.records);
  const transcript = collectTranscript(loop.records);

  const turnInputs = transcript.filter(
    (record) => isInboxInput(record) && turn.some((entry) => entry.sequence === record.sequence),
  );

  const named = collectNamedInbox(turnInputs);
  const unread = loop.step.input.inbox.filter((record) => !named.has(record.sequence));

  if (unread.length === 0 && turnInputs.length > 0) {
    return;
  }

  const [opening] = transcript;

  const surroundingsVersion =
    opening?.kind === modelTranscriptOpenedCodec.kind
      ? modelTranscriptOpenedCodec.decode(opening.payload).surroundingsVersion
      : undefined;

  // A rebuilt transcript already holds the images of the inputs it carried, so the read leaves a
  // message that would push them past the limit for the next step, and no image of the request goes.
  const carriedImages = start?.kind === 'rebuild' ? tallyImages(turnInputs) : undefined;

  const rendered = await readLoopTurnInput(loop.step, unread, start, {
    surroundingsVersion,
    ...(carriedImages === undefined ? {} : { carriedImages }),
  });

  const read = new Set(rendered.read);

  for (const record of unread) {
    if (read.has(record.sequence)) {
      loop.silence.take(record);
    }
  }

  const owner = unread.findLast(
    (record) => record.kind === 'owner_message' && read.has(record.sequence),
  );

  const payload = modelInputAddedCodec.parse({
    ...run.model,
    source: 'inbox',
    ...(isClockOnly(unread) ? { isClock: true } : {}),
    read: rendered.read,
    marks: rendered.marks,
  });

  await writeStepRecords(loop, [
    {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      payload: modelInputAddedCodec.encode(payload),
      erasable: {
        messages: rendered.messages,
        markers: rendered.markers,
        ...(rendered.sources.length === 0 ? {} : { policySources: [...rendered.sources] }),
        ...(owner === undefined ? {} : { ownerSequence: owner.sequence }),
      },
      attachments: rendered.images,
    },
  ]);
}

function isInboxInput(record: LogRecord): boolean {
  return (
    record.kind === modelInputAddedCodec.kind &&
    modelInputAddedCodec.decode(record.payload).source === 'inbox'
  );
}

function tallyImages(records: readonly LogRecord[]): ImageTally {
  const sizes = records.flatMap((record) =>
    collectImageBlocks(record).map((block) => toBase64Length(block.bytes)),
  );

  return { count: sizes.length, bytes: sizes.reduce((total, size) => total + size, 0) };
}
