import { z } from 'zod';

// Why a call changes nothing, with a sentence that says what to do.
export interface ReminderRefusal<Kind extends string> {
  readonly kind: Kind;
  readonly sentence: string;
}

export function buildRefusalSchema<const Kinds extends readonly [string, ...string[]]>(
  kinds: Kinds,
) {
  return z.strictObject({ kind: z.enum(kinds), sentence: z.string() });
}

export const NOT_FOUND = {
  kind: 'not-found',
  sentence: 'No reminder has that ID. The list of reminders gives the IDs.',
} as const;

export const PAST = {
  kind: 'past',
  sentence: 'That time has already passed. Pick a time in the future.',
} as const;

export const UNREADABLE = {
  kind: 'unreadable',
  sentence: "That reminder can't be read, so it can't change. It can be cancelled or forgotten.",
} as const;

export const NO_NEXT_TIME = {
  kind: 'no-next-time',
  sentence: 'That reminder has no next time to change.',
} as const;
