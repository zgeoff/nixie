import type { Parsed } from '@heynixie/core';
import { MAX_TEXT_LENGTH } from '../constants.ts';
import type { SetReminderInput } from '../types.ts';
import { parseDueAtMs } from './parse-due-at-ms.ts';

const RECURRENCE_FIELDS = new Set([
  'repeat',
  'recurrence',
  'rrule',
  'every',
  'interval',
  'schedule',
]);

const SET_FIELDS = new Set(['text', 'dueAtMs']);

export function parseSetReminderInput(input: unknown): Parsed<SetReminderInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with text and dueAtMs' };
  }

  const recurrence = Object.keys(input).find((field) => RECURRENCE_FIELDS.has(field));

  if (recurrence !== undefined) {
    return {
      kind: 'invalid',
      issue: `repeating reminders are not supported yet; drop ${recurrence} and set a one-time reminder`,
    };
  }

  const unknown = Object.keys(input).find((field) => !SET_FIELDS.has(field));

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; set takes only text and dueAtMs` };
  }

  if (!('text' in input) || typeof input.text !== 'string' || input.text.trim() === '') {
    return { kind: 'invalid', issue: 'set text to the words the reminder should say' };
  }

  if (input.text.length > MAX_TEXT_LENGTH) {
    return { kind: 'invalid', issue: `shorten text to at most ${MAX_TEXT_LENGTH} characters` };
  }

  const rawDueAtMs = 'dueAtMs' in input ? input.dueAtMs : undefined;
  const dueAtMs = parseDueAtMs(rawDueAtMs);

  if (dueAtMs.kind === 'invalid') {
    return dueAtMs;
  }

  return { kind: 'valid', input: { text: input.text, dueAtMs: dueAtMs.input } };
}
