import type { Parsed } from '@heynixie/core';
import type { RescheduleReminderInput } from '../types.ts';
import { parseDueAtMs } from './parse-due-at-ms.ts';

export function parseRescheduleReminderInput(input: unknown): Parsed<RescheduleReminderInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with reminderID and dueAtMs' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'reminderID' && field !== 'dueAtMs');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only reminderID and dueAtMs` };
  }

  if (!('reminderID' in input) || typeof input.reminderID !== 'string' || input.reminderID === '') {
    return {
      kind: 'invalid',
      issue: 'set reminderID to the ID that reminders.set or reminders.list returned',
    };
  }

  const rawDueAtMs = 'dueAtMs' in input ? input.dueAtMs : undefined;
  const dueAtMs = parseDueAtMs(rawDueAtMs);

  if (dueAtMs.kind === 'invalid') {
    return dueAtMs;
  }

  return { kind: 'valid', input: { reminderID: input.reminderID, dueAtMs: dueAtMs.input } };
}
