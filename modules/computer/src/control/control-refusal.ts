import { z } from 'zod';

// Why the desktop did not change hands.
export const controlRefusal = z.object({
  kind: z.enum(['already-asked', 'held', 'no-computer', 'not-asked', 'not-held', 'page-closed']),
  message: z.string(),
});

export type ControlRefusal = z.infer<typeof controlRefusal>;
