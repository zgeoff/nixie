import type { Parsed } from '@heynixie/core';
import {
  MAX_CITED_EVENTS,
  MAX_GIST_LENGTH,
  MAX_ID_LENGTH,
  MAX_TOPIC_LENGTH,
  MAX_TRIGGERS,
  MAX_TRIGGER_LENGTH,
  MEMORY_SUBJECTS,
} from '../constants.ts';
import type { MemorySubject } from '../types.ts';

export interface ContentFields {
  readonly text?: string;
  readonly subject?: MemorySubject;
  readonly eventIDs?: readonly string[];
  readonly gist?: string;
  readonly topic?: string;
  readonly triggers?: readonly string[];
  readonly untilMs?: number | null;
}

// Checks whichever content fields the input holds. A model sends until as an ISO time; any other
// caller may send untilMs. The text's length limit hangs on the subject, so
// the operation checks it against the item.
export function parseContentFields(input: object): Parsed<ContentFields> {
  const fields: {
    text?: string;
    subject?: MemorySubject;
    eventIDs?: readonly string[];
    gist?: string;
    topic?: string;
    triggers?: readonly string[];
    untilMs?: number | null;
  } = {};

  if ('text' in input) {
    if (typeof input.text !== 'string' || input.text.trim() === '') {
      return { kind: 'invalid', issue: 'set text to the fact to remember, in a full sentence' };
    }

    fields.text = input.text.trim();
  }

  if ('subject' in input) {
    const subject = MEMORY_SUBJECTS.find((candidate) => candidate === input.subject);

    if (subject === undefined) {
      return { kind: 'invalid', issue: "set subject to 'owner', 'shared' or 'self'" };
    }

    fields.subject = subject;
  }

  if ('eventIDs' in input) {
    const eventIDs = parseTexts(input.eventIDs, MAX_CITED_EVENTS, MAX_ID_LENGTH);

    if (eventIDs === undefined) {
      return {
        kind: 'invalid',
        issue: `set eventIDs to a list of at most ${MAX_CITED_EVENTS} event IDs this item comes from`,
      };
    }

    fields.eventIDs = [...new Set(eventIDs)];
  }

  if ('gist' in input) {
    if (typeof input.gist !== 'string' || input.gist.length > MAX_GIST_LENGTH) {
      return {
        kind: 'invalid',
        issue: `set gist to one line of at most ${MAX_GIST_LENGTH} characters`,
      };
    }

    fields.gist = input.gist.trim();
  }

  if ('topic' in input) {
    if (typeof input.topic !== 'string' || input.topic.length > MAX_TOPIC_LENGTH) {
      return {
        kind: 'invalid',
        issue: `set topic to a path such as home/garden, of at most ${MAX_TOPIC_LENGTH} characters`,
      };
    }

    fields.topic = input.topic.trim().toLowerCase();
  }

  if ('triggers' in input) {
    const triggers = parseTexts(input.triggers, MAX_TRIGGERS, MAX_TRIGGER_LENGTH);

    if (triggers === undefined) {
      return {
        kind: 'invalid',
        issue: `set triggers to at most ${MAX_TRIGGERS} phrases of at most ${MAX_TRIGGER_LENGTH} characters`,
      };
    }

    fields.triggers = triggers;
  }

  if ('until' in input) {
    const untilMs = parseUntil(input.until);

    if (untilMs === undefined) {
      return {
        kind: 'invalid',
        issue:
          'set until to an ISO time with an offset, such as 2026-10-19T23:59:59+01:00, or null',
      };
    }

    fields.untilMs = untilMs;
  }

  if ('untilMs' in input) {
    if (
      input.untilMs !== null &&
      (typeof input.untilMs !== 'number' || !Number.isSafeInteger(input.untilMs))
    ) {
      return {
        kind: 'invalid',
        issue: 'set untilMs to the end time in whole milliseconds since 1970, or null for no end',
      };
    }

    fields.untilMs = input.untilMs;
  }

  return { kind: 'valid', input: fields };
}

function parseTexts(value: unknown, maxItems: number, maxLength: number): string[] | undefined {
  if (!Array.isArray(value) || value.length > maxItems) {
    return undefined;
  }

  const texts = value.filter(
    (item): item is string =>
      typeof item === 'string' && item.trim() !== '' && item.length <= maxLength,
  );

  return texts.length === value.length ? texts.map((text) => text.trim()) : undefined;
}

// An ISO time with an offset, so the end never depends on the host's zone.
const isoWithOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;

function parseUntil(value: unknown): number | null | undefined {
  if (value === null) {
    return null;
  }

  if (typeof value !== 'string' || !isoWithOffset.test(value)) {
    return undefined;
  }

  const untilMs = Date.parse(value);

  return Number.isNaN(untilMs) ? undefined : untilMs;
}
