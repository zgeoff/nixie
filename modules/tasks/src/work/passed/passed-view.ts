import { field } from '@heynixie/kernel';
import { z } from 'zod';

// A time that came late, or that went by and started nothing.
export const passedView = z.object({
  dueAtMs: field.time(),
  cameAtMs: field.time().nullable(),

  // How many earlier times went by unheard with it.
  missed: z.int(),

  // Why it started nothing, or null when it came late. held: the task was held. working: its last start
  // still worked. Any other is the trigger's own.
  reason: z.string().nullable(),
});

export type PassedView = z.infer<typeof passedView>;
