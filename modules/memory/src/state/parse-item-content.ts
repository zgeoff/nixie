import type { JsonObject, JsonValue, Parsed } from '@heynixie/core';
import { MEMORY_SUBJECTS } from '../constants.ts';
import type { ItemContent, MemorySubject } from '../types.ts';

// The content fields that a remembered and an edited event share.
export function parseItemContent(kind: string, payload: JsonObject): Parsed<ItemContent> {
  const text = payload['text'];
  const subject = payload['subject'];
  const gist = payload['gist'];
  const topic = payload['topic'];
  const triggers = payload['triggers'];
  const untilMs = payload['untilMs'];
  const eventIDs = payload['eventIDs'];

  if (typeof text !== 'string') {
    return invalid(kind, 'text');
  }

  if (!isSubject(subject)) {
    return invalid(kind, 'subject');
  }

  if (typeof gist !== 'string' || typeof topic !== 'string') {
    return invalid(kind, 'gist and topic');
  }

  if (!Array.isArray(triggers) || !triggers.every((trigger) => typeof trigger === 'string')) {
    return invalid(kind, 'triggers');
  }

  if (untilMs !== null && (typeof untilMs !== 'number' || !Number.isSafeInteger(untilMs))) {
    return invalid(kind, 'untilMs');
  }

  if (!Array.isArray(eventIDs) || !eventIDs.every((eventID) => typeof eventID === 'string')) {
    return invalid(kind, 'eventIDs');
  }

  return {
    kind: 'valid',
    input: {
      text,
      subject,
      gist,
      topic,
      triggers: triggers.filter((trigger) => isText(trigger)),
      untilMs,
      eventIDs: eventIDs.filter((eventID) => isText(eventID)),
    },
  };
}

function invalid(kind: string, field: string): { kind: 'invalid'; issue: string } {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}

function isSubject(value: unknown): value is MemorySubject {
  return MEMORY_SUBJECTS.some((subject) => subject === value);
}

function isText(value: JsonValue): value is string {
  return typeof value === 'string';
}
