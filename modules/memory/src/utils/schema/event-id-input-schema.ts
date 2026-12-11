import { z } from 'zod';

export const eventIDInputSchema = z
  .string()
  .regex(/^#?[1-9][0-9]{0,14}$/u)
  .describe(
    'The number after # in an event stamp, or an eventID that log.read returns, such as 4182.',
  );

export function toEventSequences(eventIDs: readonly string[]): readonly number[] {
  return eventIDs.map((eventID) => Number(eventID.replace(/^#/u, '')));
}
