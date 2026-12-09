import type { JSONObject, LogRecord } from '@heynixie/log/records';
import type { AnswerMessage, InputBlock, InputMessage, ModelInput } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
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

export type BuiltInput =
  | { status: 'ready'; input: ModelInput }
  | { status: 'open_round'; message: number }
  | { status: 'no_opening' };

export function buildInput(records: readonly LogRecord[]): BuiltInput {
  const ordered = records.toSorted((left, right) => left.sequence - right.sequence);
  const opening = ordered.findLast((record) => record.kind === 'model.transcript_opened');

  if (opening === undefined) {
    return { status: 'no_opening' };
  }

  const entries = collectTranscriptEntries(
    ordered.filter((record) => record.sequence > opening.sequence),
  );

  const cut = findImageCut(entries);
  const results = collectResults(entries);
  const openingFields = transcriptOpenedFieldsSchema.parse(getReadableFields(opening));

  const messages: ModelInput['messages'] = [
    ...renderMessages(opening.sequence, openingFields.messages, cut),
  ];

  for (const entry of entries) {
    if (entry.kind === 'message') {
      const answered = collectAnsweredCalls(entry, results);

      if (answered === null) {
        return { status: 'open_round', message: entry.sequence };
      }

      messages.push(
        entry.message,
        ...answered.flatMap((result) => renderMessages(result.sequence, result.messages, cut)),
      );
    } else if (isInTurnOrder(entry.payload)) {
      messages.push(...renderMessages(entry.sequence, entry.messages, cut));
    }
  }

  return {
    status: 'ready',
    input: {
      cacheKey: modelTranscriptOpenedCodec.decode(opening.payload).cacheKey,
      system: openingFields.system,
      tools: openingFields.tools,
      messages,
    },
  };
}

interface MessageEntry {
  kind: 'message';
  sequence: number;
  calls: number;
  message: AnswerMessage;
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
            .with('images', () => imagesFieldsSchema.parse(fields))
            .with('tool', () => ({ ...toolFieldsSchema.parse(fields), markers: [] }))
            .with('inbox', 'notice', () => ({
              ...inputAddedFieldsSchema.parse(fields),
              markers: [],
            }))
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

interface ImageCut {
  from: number;
  markers: readonly Marker[];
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

function collectResults(entries: readonly TranscriptEntry[]): ReadonlyMap<string, InputEntry> {
  const results = new Map<string, InputEntry>();

  for (const entry of entries) {
    if (
      entry.kind === 'input' &&
      entry.payload.source === 'tool' &&
      !results.has(entry.payload.callKey)
    ) {
      results.set(entry.payload.callKey, entry);
    }
  }

  return results;
}

// A marker names its image by the record that holds it and the image's place among that record's
// images, so the order in which records are rendered changes no marker.
function renderMessages(
  sequence: number,
  messages: readonly InputMessage[],
  cut: ImageCut | null,
): InputMessage[] {
  if (cut === null || sequence >= cut.from) {
    return [...messages];
  }

  let place = 0;

  return messages.map((message) => ({
    ...message,
    content: message.content.map((block): InputBlock => {
      if (block.type !== 'image') {
        return block;
      }

      const marker = cut.markers.find(
        (candidate) => candidate.record === sequence && candidate.place === place,
      );

      invariant(marker, `image ${place} of record ${sequence} is cut and has no marker`);

      place += 1;

      return { type: 'text', text: marker.text };
    }),
  }));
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
