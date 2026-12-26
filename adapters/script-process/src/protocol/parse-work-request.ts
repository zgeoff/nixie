import { z } from 'zod';
import { nextSchema } from './next-schema.ts';
import type { WorkRequest } from './types.ts';

const workRequest = z.object({
  opening: z.string(),
  done: z.object({ jobID: z.string(), next: nextSchema }).nullable(),
});

// What the program sent, or null for anything else, since a script that broke out of the engine could
// send what it likes.
export function parseWorkRequest(text: string): WorkRequest | null {
  try {
    return workRequest.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}
