import type { JsonObject, Ref } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface ReminderToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The reminders whose words a done result holds, so forgetting one erases the transcript's copy.
  readonly sources?: (value: unknown) => readonly Ref[];
}

const reminderID = {
  type: 'string',
  description: 'The reminder ID that reminders_set or reminders_list returned.',
} as const;

const dueAtMs = {
  type: 'integer',
  description:
    'When the reminder comes, in whole milliseconds since 1970-01-01T00:00Z, such as 1798761600000 for 2027-01-01T00:00Z.',
} as const;

// The reminder tools a model may call. Forgetting a reminder stays with the owner, so no tool forgets.
export const REMINDER_TOOL_SPECS: readonly ReminderToolSpec[] = [
  {
    name: 'reminders_set',
    operation: 'reminders.set',
    sources: (value) => collectSetSources(value),
    description:
      'Sets a one-time reminder and returns its ID. When it comes due, you receive its text in ' +
      'the conversation. Use it to remind the owner, resume something you intend to do, or ' +
      'revisit a thought at a better time. A time that has passed comes back as in-the-past, ' +
      "with the time now. A reminder can't repeat.",
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: {
          type: 'string',
          description: 'What the reminder says when it comes, such as "Put the bins out".',
        },
        dueAtMs,
      },
      required: ['text', 'dueAtMs'],
    },
  },
  {
    name: 'reminders_list',
    operation: 'reminders.list',
    sources: (value) => collectListedSources(value),
    description:
      'Lists reminders, each with its ID, text, due time in milliseconds since 1970 UTC and ' +
      'state. Use it to answer what reminders the owner has, or to find the ID to change one. ' +
      'Set include to all for reminders that came or were cancelled too.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        include: {
          type: 'string',
          enum: ['upcoming', 'all'],
          description: 'upcoming (the default) for reminders still to come, or all.',
        },
      },
    },
  },
  {
    name: 'reminders_reschedule',
    operation: 'reminders.reschedule',
    description:
      'Moves a reminder that is still to come to another time, and returns its new due time. ' +
      'Use it when the owner wants a reminder moved. A reminder that came or was cancelled ' +
      'cannot move, and a time that has passed comes back as in-the-past.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reminderID,
        dueAtMs: { ...dueAtMs, description: `The new time. ${dueAtMs.description}` },
      },
      required: ['reminderID', 'dueAtMs'],
    },
  },
  {
    name: 'reminders_cancel',
    operation: 'reminders.cancel',
    description:
      'Cancels a reminder that is still to come, so it never comes. Use it when the owner no ' +
      'longer wants it. A reminder that already came or was cancelled stays as it is.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { reminderID },
      required: ['reminderID'],
    },
  },
];

function collectSetSources(value: unknown): readonly Ref[] {
  return isRecord(value) && typeof value['reminderID'] === 'string'
    ? [{ type: REMINDER_SUBJECT_TYPE, id: value['reminderID'] }]
    : [];
}

function collectListedSources(value: unknown): readonly Ref[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((reminder: unknown) =>
    isRecord(reminder) && typeof reminder['reminderID'] === 'string'
      ? [{ type: REMINDER_SUBJECT_TYPE, id: reminder['reminderID'] }]
      : [],
  );
}
