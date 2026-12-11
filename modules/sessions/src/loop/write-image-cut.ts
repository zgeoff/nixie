import type { LogRecord } from '@heynixie/log/records';
import { imagesFieldsSchema, inputAddedFieldsSchema, modelInputAddedCodec } from '@heynixie/models';
import { mintBlockID, renderSystemMessage } from '@heynixie/wire/text';
import invariant from 'tiny-invariant';
import { formatMessageTime } from '../message/format-message-time';
import { collectTranscript } from './collect-transcript';
import type { CutImage, RecordImages } from './pick-image-cut';
import { pickImageCut } from './pick-image-cut';
import type { ImageRecord } from './read-transcript-images';
import { StepCutError } from './step-cut-error';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeStepRecords } from './write-step-records';

// When the input's images pass the profile's limit, writes an images record that leaves the oldest
// out as markers, and its notice, in one transaction. The record keeps every marker of the images
// record before it, so a marker the model has read never changes.
export async function writeImageCut(loop: LoopStep, images: readonly ImageRecord[]): Promise<void> {
  const transcript = collectTranscript(loop.records);
  const earlier = findEarlierCut(transcript);

  const cut = pickImageCut(
    images.map((entry) => toRecordImages(entry)),
    earlier,
    loop.loop.images,
  );

  if (cut === null) {
    return;
  }

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.images.before');
  }

  // a plain object for each marker, which a record's fields take as JSON
  const markers = [
    ...(earlier?.markers ?? []),
    ...cut.images.map((image) => ({ ...image, text: renderMarker(transcript, image) })),
  ].map((marker) => ({ record: marker.record, place: marker.place, text: marker.text }));

  const run = loop.step.run;

  const now = new Date(run.context.clock.now());

  const at = formatMessageTime(now, null, { defaultZone: run.defaultZone, now });

  const toPayload = (source: Record<string, unknown>) =>
    modelInputAddedCodec.encode(modelInputAddedCodec.parse({ ...run.model, ...source }));

  await writeStepRecords(loop, [
    {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      payload: toPayload({ source: 'images', from: cut.from }),
      erasable: { messages: [], markers },
    },
    {
      kind: modelInputAddedCodec.kind,
      definitions: run.context.definitions(),
      payload: toPayload({ source: 'notice' }),
      erasable: {
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: renderImagesNotice(cut.images.length, at) }],
          },
        ],
      },
    },
  ]);

  if (NIXIE_TEST_BUILD) {
    await waitAtLoopPoint(loop, 'loop.images.stored');
  }
}

interface Marker {
  readonly record: number;
  readonly place: number;
  readonly text: string;
}

interface KeptCut {
  readonly from: number;
  readonly markers: readonly Marker[];
}

// Only the newest images record counts, because each one keeps the markers of the one before it.
function findEarlierCut(transcript: readonly LogRecord[]): KeptCut | null {
  const record = transcript.findLast(
    (entry) =>
      entry.kind === modelInputAddedCodec.kind &&
      modelInputAddedCodec.decode(entry.payload).source === 'images',
  );

  if (record === undefined) {
    return null;
  }

  const from = modelInputAddedCodec.decode(record.payload).from;

  invariant(from !== undefined, `images record ${record.sequence} names no first record`);
  invariant(record.erasable.status === 'readable', `images record ${record.sequence} has no key`);

  return { from, markers: imagesFieldsSchema.parse(record.erasable.fields).markers };
}

// A forget that took a record's bytes after the step read the record cuts the step, as the gate
// does for a write.
function toRecordImages(entry: ImageRecord): RecordImages {
  if (entry.kind === 'lost') {
    throw new StepCutError();
  }

  return {
    record: entry.record,
    bytes: entry.images.map((image) => toBase64Length(image.bytes.length)),
  };
}

// An image of a tool's result reads as the inbox marks a tool's image, and any other image as a
// rebuilt session marks an image you sent, numbered from 1 within its message.
function renderMarker(transcript: readonly LogRecord[], image: CutImage): string {
  const record = transcript.find((entry) => entry.sequence === image.record);

  invariant(record?.erasable.status === 'readable', `record ${image.record} has no key`);

  const id = mintBlockID();

  if (
    record.kind === modelInputAddedCodec.kind &&
    modelInputAddedCodec.decode(record.payload).source === 'tool'
  ) {
    return `<tool-image id="${id}"/>`;
  }

  return `<dropped-image id="${id}" n="${String(pickPlaceInMessage(record, image.place) + 1)}"/>`;
}

// the image's place among the images of its own message, from the image's place in its record
function pickPlaceInMessage(record: LogRecord, place: number): number {
  invariant(record.erasable.status === 'readable', `record ${record.sequence} has no key`);

  const messages = inputAddedFieldsSchema.parse(record.erasable.fields).messages;
  let before = 0;

  for (const message of messages) {
    const count = message.content.filter((block) => block.type === 'image').length;

    if (place < before + count) {
      return place - before;
    }

    before += count;
  }

  throw new Error(`record ${record.sequence} holds no image at place ${place}`);
}

function renderImagesNotice(count: number, at: string): string {
  const images = count === 1 ? '1 older image' : `${String(count)} older images`;

  return renderSystemMessage({
    type: 'images',
    at,
    body: `To keep this conversation within its image limit, nixie left out ${images}. You can no longer see ${count === 1 ? 'it' : 'them'}: a marker stands where each one was.`,
  });
}
