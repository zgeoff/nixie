import type { LogRecord } from '@heynixie/log/records';
import { imagesFieldsSchema, inputAddedFieldsSchema, modelInputAddedCodec } from '@heynixie/models';
import type { InputBlock } from '@heynixie/wire/loop';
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

// A record of your message holds each image's marker before it, and an approved call's result holds
// its images' markers in its text, so the left-out image keeps the marker the model read beside it.
// A tool's result holds none, so its image gets a marker as the inbox marks a tool's image.
function renderMarker(transcript: readonly LogRecord[], image: CutImage): string {
  const record = transcript.find((entry) => entry.sequence === image.record);

  invariant(record?.erasable.status === 'readable', `record ${image.record} has no key`);

  const messages = inputAddedFieldsSchema.parse(record.erasable.fields).messages;

  return findRecordMarker(messages, image.place) ?? `<tool-image id="${mintBlockID()}"/>`;
}

const markerPattern = /<(?:dropped-image id="[0-9a-f]+" n="\d+"|tool-image id="[0-9a-f]+")\/>/gu;

// The marker the record holds for its image at `place`: a text block that is one marker, right
// before the image, or else the image's marker among the last markers of its message's text, which
// the host writes after anything a tool or a person wrote.
function findRecordMarker(
  messages: readonly { readonly content: readonly InputBlock[] }[],
  place: number,
): string | null {
  let before = 0;

  for (const message of messages) {
    const content = message.content;
    const images = content.flatMap((block, index) => (block.type === 'image' ? [index] : []));
    const index = images[place - before];

    if (index === undefined) {
      before += images.length;
      continue;
    }

    const own = pickMarkerBlock(content, index);

    if (own !== null) {
      return own;
    }

    const unmarked = images.filter((at) => pickMarkerBlock(content, at) === null);

    const inText = content.flatMap((block) =>
      block.type === 'text' && !isMarkerBlock(block.text)
        ? [...block.text.matchAll(markerPattern)].map((found) => found[0])
        : [],
    );

    return inText.slice(-unmarked.length)[unmarked.indexOf(index)] ?? null;
  }

  return null;
}

function pickMarkerBlock(content: readonly InputBlock[], index: number): string | null {
  const block = content[index - 1];

  return block?.type === 'text' && isMarkerBlock(block.text) ? block.text : null;
}

function isMarkerBlock(text: string): boolean {
  return [...text.matchAll(markerPattern)].some((found) => found[0] === text);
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
