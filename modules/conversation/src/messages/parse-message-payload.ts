import type { JsonObject } from '@heynixie/kernel';
import type { MessageFile, OpenedText } from '../types.ts';
import { pastedSpans } from './pasted-spans.ts';

// A message's opened payload: its text, and the file it refers to when it has one. A payload of
// another shape is damaged, never dropped.
export function parseMessagePayload(payload: JsonObject, eventID: string): OpenedText {
  const text = payload['text'];

  if (typeof text !== 'string') {
    return { kind: 'damaged', detail: `event ${eventID} has no text` };
  }

  const sessionLabel = pickSessionLabel(payload['sessionLabel']);
  const pasted = pastedSpans.safeParse(payload['pasted']);

  const words = {
    text,
    ...(sessionLabel === null ? {} : { sessionLabel }),
    ...(pasted.success ? { pasted: pasted.data } : {}),
  };

  if (!('file' in payload)) {
    return { kind: 'present', ...words };
  }

  const file = parseMessageFile(payload['file']);

  return file === null
    ? { kind: 'damaged', detail: `event ${eventID} has a bad file reference` }
    : { kind: 'present', ...words, file };
}

// On one line. A blank label is none.
function pickSessionLabel(value: unknown): string | null {
  const label = typeof value === 'string' ? value.replaceAll(/\s+/gu, ' ').trim() : '';

  return label === '' ? null : label;
}

function parseMessageFile(value: unknown): MessageFile | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const file = 'file' in value ? value.file : undefined;
  const name = 'name' in value ? value.name : undefined;
  const bytes = 'bytes' in value ? value.bytes : undefined;
  const mediaType = 'mediaType' in value ? value.mediaType : undefined;

  if (
    typeof file !== 'string' ||
    typeof name !== 'string' ||
    typeof bytes !== 'number' ||
    typeof mediaType !== 'string'
  ) {
    return null;
  }

  return { file, name, bytes, mediaType };
}
