import type { JsonObject } from '@heynixie/kernel';
import type { OpenedText } from '../types.ts';

// A message's opened payload: its text, and the IDs of the files it holds when it holds any. A
// payload of another shape is damaged, never dropped.
export function parseMessagePayload(payload: JsonObject, eventID: string): OpenedText {
  const text = payload['text'];

  if (typeof text !== 'string') {
    return { kind: 'damaged', detail: `event ${eventID} has no text` };
  }

  if (!('files' in payload)) {
    return { kind: 'present', text };
  }

  const files = payload['files'];

  return Array.isArray(files) && files.every((file) => typeof file === 'string')
    ? { kind: 'present', text, files }
    : { kind: 'damaged', detail: `event ${eventID} has a bad file list` };
}
