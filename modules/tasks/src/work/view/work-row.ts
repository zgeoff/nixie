import { field } from '@heynixie/kernel';
import { z } from 'zod';

// One piece of work beside tasks, such as a coding session.
export const workRow = z.object({
  subject: z.object({ type: z.string(), id: z.string() }),
  name: z.string(),

  // Whether nixie started it, or somebody else did and nixie follows it.
  how: z.enum(['started', 'joined']),

  // let-go: nixie no longer follows it, and it may still run. unsure: nixie never learned whether it
  // started.
  standing: z.enum(['open', 'let-go', 'ended', 'unsure']),

  // In words, such as Waiting for you, or null when nixie can't tell.
  state: z.string().nullable(),
  waitsForYou: z.boolean(),
  lastEventAtMs: field.time().nullable(),

  // Its own page.
  href: z.string(),
});

export type WorkRow = z.infer<typeof workRow>;
