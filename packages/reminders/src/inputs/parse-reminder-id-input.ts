import type { Parsed } from '@heynixie/core';
import type { ReminderIDInput } from '../types.ts';

export function parseReminderIDInput(input: unknown): Parsed<ReminderIDInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with reminderID' };
  }

  const unknown = Object.keys(input).find((field) => field !== 'reminderID');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `remove ${unknown}; send only reminderID` };
  }

  if (!('reminderID' in input) || typeof input.reminderID !== 'string' || input.reminderID === '') {
    return {
      kind: 'invalid',
      issue: 'set reminderID to the ID that reminders.set or reminders.list returned',
    };
  }

  return { kind: 'valid', input: { reminderID: input.reminderID } };
}
