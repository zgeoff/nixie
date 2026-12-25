import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const sealedPlaces = z.object({
  places: z.array(z.string()),

  // The places among what the user's rules last covered. A task's first event has none.
  coveredPlaces: z.array(z.string()).default([]),
});

export type SealedPlaces = z.infer<typeof sealedPlaces>;

// Where a task's tools may send, from the event that made or last changed the task. An address is
// personal, so only the sealed part of the event holds it.
export function parseSealedPlaces(payload: unknown): SealedPlaces {
  return parseStored(TASK_KINDS.created, sealedPlaces, payload);
}
