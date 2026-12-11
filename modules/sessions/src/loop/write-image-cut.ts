import type { LogRecord } from '@heynixie/log/records';
import { imagesFieldsSchema, inputAddedFieldsSchema, modelInputAddedCodec } from '@heynixie/models';
import { mintBlockID, renderSystemMessage } from '@heynixie/wire/text';
import invariant from 'tiny-invariant';
import { formatMessageTime } from '../message/format-message-time';
import { collectImageBlocks } from './collect-image-blocks';
import { collectTranscript } from './collect-transcript';
import type { CutImage, ImageCut, RecordImages } from './pick-image-cut';
import { pickImageCut } from './pick-image-cut';
import { toBase64Length } from './to-base64-length';
import type { LoopStep } from './types';
import { waitAtLoopPoint } from './wait-at-loop-point';
import { writeStepRecords } from './write-step-records';

// When the input's images pass the profile's limit, writes an images record that leaves the oldest
// out as markers, and its notice, in one transaction. It keeps every marker of the images record
// before it, so a marker the model has read never changes.
export async function writeImageCut(loop: LoopStep): Promise<void> {
  const transcript = collectTranscript(loop.records);
  const earlier = findEarlierCut(transcript);
  const cut = pickImageCut(collectRecordImages(transcript), earlier, loop.loop.images);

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
            content: [{ type: 'text', text: renderImagesNotice(cut, at) }],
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

function collectRecordImages(transcript: readonly LogRecord[]): readonly RecordImages[] {
  return transcript.flatMap((record) => {
    const blocks = collectImageBlocks(record);

    return blocks.length === 0
      ? []
      : [{ record: record.sequence, bytes: blocks.map((block) => toBase64Length(block.bytes)) }];
  });
}

// An inbox record names the marker the host wrote beside each image, so the left-out image keeps
// the marker the model read beside it. A tool's result names none, so its image gets a marker as
// the inbox marks a tool's image.
function renderMarker(transcript: readonly LogRecord[], image: CutImage): string {
  const record = transcript.find((entry) => entry.sequence === image.record);

  invariant(record?.erasable.status === 'readable', `record ${image.record} has no key`);

  const shown = isInboxInput(record)
    ? inputAddedFieldsSchema
        .parse(record.erasable.fields)
        .markers.find((marker) => marker.place === image.place)
    : undefined;

  return shown?.text ?? `<tool-image id="${mintBlockID()}"/>`;
}

function isInboxInput(record: LogRecord): boolean {
  return (
    record.kind === modelInputAddedCodec.kind &&
    modelInputAddedCodec.decode(record.payload).source === 'inbox'
  );
}

function renderImagesNotice(cut: ImageCut, at: string): string {
  const count = cut.images.length;
  const older = cut.isOversized ? '' : 'older ';
  const images = count === 1 ? `1 ${older}image` : `${String(count)} ${older}images`;

  const reason = cut.isOversized
    ? "A tool's result held more images than one request to this model carries, so"
    : 'To keep this conversation within its image limit,';

  return renderSystemMessage({
    type: 'images',
    at,
    body: `${reason} nixie left out ${images}. You can no longer see ${count === 1 ? 'it' : 'them'}: a marker stands where each one was.`,
  });
}
