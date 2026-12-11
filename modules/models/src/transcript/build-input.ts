import type { JSONObject, LogRecord } from '@heynixie/log/records';
import type { AnswerMessage, InputBlock, InputMessage, ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { isAnswerToKey } from './is-answer-to-key';
import {
  imagesFieldsSchema,
  inputAddedFieldsSchema,
  inputAddedPayloadSchema,
  modelInputAddedCodec,
  toolFieldsSchema,
} from './model-input-added-codec';
import { messageFieldsSchema } from './model-message-codec';
import {
  modelTranscriptOpenedCodec,
  transcriptOpenedFieldsSchema,
} from './model-transcript-opened-codec';

// The record that holds an image the input sends, and the image's place among that record's
// images. A ready input names one for each of its image blocks, in block order, so the frame takes
// each image's bytes from its own record.
export type ImageRef = Record<'record' | 'place', number>;

// no_marker names an image that the newest images record leaves out and gives no marker: the record
// that holds the image, and the image's place among that record's images.
export type BuiltInput =
  | { status: 'ready'; input: ModelInput; images: ImageRef[] }
  | { status: 'open_round'; message: number }
  | { status: 'no_marker'; record: number; image: number }
  | { status: 'no_opening' };

interface MessageEntry {
  kind: 'message';
  sequence: number;
  calls: number;
  message: AnswerMessage;
}

interface ShownMarker {
  place: number;
  text: string;
}

interface InputPart {
  kind: 'input';
  sequence: number;
  messages: readonly InputMessage[];
  shown: readonly ShownMarker[];
}

type TranscriptPart = MessageEntry | InputPart;

export function buildInput(records: readonly LogRecord[]): BuiltInput {
  const ordered = records.toSorted((left, right) => left.sequence - right.sequence);
  const opening = ordered.findLast((record) => record.kind === 'model.transcript_opened');

  if (opening === undefined) {
    return { status: 'no_opening' };
  }

  const entries = collectTranscriptEntries(
    ordered.filter((record) => record.sequence > opening.sequence),
  );

  const results = collectResults(entries);
  const openingFields = transcriptOpenedFieldsSchema.parse(getReadableFields(opening));

  const parts: TranscriptPart[] = [
    { kind: 'input', sequence: opening.sequence, messages: openingFields.messages, shown: [] },
  ];

  for (const entry of entries) {
    if (entry.kind === 'message') {
      const answered = collectAnsweredCalls(entry, results);

      if (answered === null) {
        return { status: 'open_round', message: entry.sequence };
      }

      parts.push(entry, ...answered);
    } else if (isInTurnOrder(entry.payload)) {
      parts.push(entry);
    }
  }

  const rendered = renderParts(parts, findImageCut(entries));

  if (rendered.status === 'no_marker') {
    return rendered;
  }

  return {
    status: 'ready',
    input: {
      cacheKey: modelTranscriptOpenedCodec.decode(opening.payload).cacheKey,
      system: openingFields.system,
      tools: openingFields.tools,
      messages: rendered.messages,
    },
    images: rendered.images,
  };
}

type InputAddedPayload = z.output<typeof inputAddedPayloadSchema>;

interface Marker {
  record: number;
  place: number;
  text: string;
}

interface InputEntry {
  kind: 'input';
  sequence: number;
  payload: InputAddedPayload;
  messages: InputMessage[];
  markers: Marker[];

  // the markers the host wrote beside this record's own images
  shown: ShownMarker[];
}

type TranscriptEntry = MessageEntry | InputEntry;

function collectTranscriptEntries(records: readonly LogRecord[]): TranscriptEntry[] {
  return records.flatMap((record): TranscriptEntry[] => {
    if (record.kind === 'model.message') {
      const message = messageFieldsSchema.parse(getReadableFields(record)).message;

      // The provider refuses an input with an unanswered call, so the count comes from the calls
      // it would receive, never from the stored count.
      return [
        {
          kind: 'message',
          sequence: record.sequence,
          calls: message.content.filter((block) => block.type === 'call').length,
          message,
        },
      ];
    }

    if (record.kind === 'model.input_added') {
      const payload = inputAddedPayloadSchema.parse(modelInputAddedCodec.decode(record.payload));
      const fields = getReadableFields(record);

      return [
        {
          kind: 'input',
          sequence: record.sequence,
          payload,
          ...match(payload.source)
            .with('images', () => ({ ...imagesFieldsSchema.parse(fields), shown: [] }))
            .with('tool', () => ({ ...toolFieldsSchema.parse(fields), markers: [], shown: [] }))
            .with('inbox', 'notice', () => {
              const parsed = inputAddedFieldsSchema.parse(fields);

              return { messages: parsed.messages, markers: [], shown: parsed.markers };
            })
            .exhaustive(),
        },
      ];
    }

    return [];
  });
}

// A live transcript never holds a record without its key: a step opens a new transcript before
// the old one's keys go.
function getReadableFields(record: LogRecord): JSONObject {
  invariant(
    record.erasable.status === 'readable',
    `transcript record ${record.sequence} has no readable fields`,
  );

  return record.erasable.fields;
}

function collectResults(entries: readonly TranscriptEntry[]): ReadonlyMap<string, InputEntry> {
  const results = new Map<string, InputEntry>();

  for (const entry of entries) {
    if (
      entry.kind === 'input' &&
      entry.payload.source === 'tool' &&
      isAnswerToKey(entry.payload.callKey, entry.messages) &&
      !results.has(entry.payload.callKey)
    ) {
      results.set(entry.payload.callKey, entry);
    }
  }

  return results;
}

function collectAnsweredCalls(
  entry: MessageEntry,
  results: ReadonlyMap<string, InputEntry>,
): InputEntry[] | null {
  const answered: InputEntry[] = [];

  for (let place = 0; place < entry.calls; place += 1) {
    const result = results.get(`${entry.sequence}:${place}`);

    if (result === undefined) {
      return null;
    }

    answered.push(result);
  }

  return answered;
}

function isInTurnOrder(payload: InputAddedPayload): boolean {
  return match(payload.source)
    .with('inbox', 'notice', () => true)
    .with('tool', 'images', () => false)
    .exhaustive();
}

interface ImageCut {
  from: number;
  markers: readonly Marker[];
}

type Rendered<Message> =
  | { status: 'rendered'; messages: Message[]; images: ImageRef[] }
  | Extract<BuiltInput, { status: 'no_marker' }>;

function renderParts(
  parts: readonly TranscriptPart[],
  cut: ImageCut | null,
): Rendered<ModelInput['messages'][number]> {
  const messages: ModelInput['messages'] = [];
  const images: ImageRef[] = [];

  for (const part of parts) {
    if (part.kind === 'message') {
      messages.push(part.message);
    } else {
      const rendered = renderMessages(part, cut);

      if (rendered.status === 'no_marker') {
        return rendered;
      }

      messages.push(...rendered.messages);
      images.push(...rendered.images);
    }
  }

  return { status: 'rendered', messages, images };
}

// A marker names its image by the record that holds it and the image's place among that record's
// images, so the order in which records are rendered changes no marker.
function renderMessages(part: InputPart, cut: ImageCut | null): Rendered<InputMessage> {
  const sequence = part.sequence;
  const isCut = cut !== null && sequence < cut.from;
  const rendered: InputMessage[] = [];
  const images: ImageRef[] = [];
  let place = 0;

  for (const message of part.messages) {
    const content: InputBlock[] = [];

    for (const block of message.content) {
      if (block.type !== 'image') {
        content.push(block);
      } else if (isCut) {
        const marker = findMarker(cut.markers, sequence, place);

        if (marker === undefined) {
          return { status: 'no_marker', record: sequence, image: place };
        }

        if (!isMarkerShown(part.shown, place, marker.text)) {
          content.push({ type: 'text', text: marker.text });
        }
      } else {
        content.push(block);
        images.push({ record: sequence, place });
      }

      place += block.type === 'image' ? 1 : 0;
    }

    rendered.push({ ...message, content });
  }

  return { status: 'rendered', messages: rendered, images };
}

function findMarker(markers: readonly Marker[], record: number, place: number): Marker | undefined {
  return markers.find((candidate) => candidate.record === record && candidate.place === place);
}

// An inbox record names the marker the host wrote beside each image, as your message and an
// approved call's result show one, so a left-out image keeps that one marker.
function isMarkerShown(shown: readonly ShownMarker[], place: number, marker: string): boolean {
  return shown.some((entry) => entry.place === place && entry.text === marker);
}

// Only the newest images record counts, because each one keeps the markers of the one before it.
function findImageCut(entries: readonly TranscriptEntry[]): ImageCut | null {
  for (const entry of entries.toReversed()) {
    if (entry.kind === 'input' && entry.payload.source === 'images') {
      return { from: entry.payload.from, markers: entry.markers };
    }
  }

  return null;
}
