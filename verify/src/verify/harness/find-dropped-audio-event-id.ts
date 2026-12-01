import type { ScriptedModelRequest } from '@heynixie/testing';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

// An owner message in the inbox names itself by id, and one in the history by its #sequence stamp.
const markerPattern =
  /<owner-message id="(?<inbox>[0-9]+)"|\[#(?<history>[0-9]+) · |<dropped-audio /gu;

// The event ID of the newest owner message that carries a <dropped-audio> marker, as the model
// reads it in its input, or null when no message carries one.
export function findDroppedAudioEventID(body: ScriptedBody): string | null {
  let eventID: string | null = null;
  let current: string | null = null;

  for (const text of collectTexts(body.messages)) {
    for (const match of text.matchAll(markerPattern)) {
      const id = match.groups?.['inbox'] ?? match.groups?.['history'];

      if (id === undefined) {
        eventID = current;
      } else {
        current = id;
      }
    }
  }

  return eventID;
}

function collectTexts(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectTexts(item));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap((item: unknown) => collectTexts(item));
  }

  return [];
}
