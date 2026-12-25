import { z } from 'zod';

// The fields of the preview service's preview that the verify CLI reads.
export const previewSchema = z.object({
  previewID: z.string(),
  status: z.enum(['waiting', 'queued', 'building', 'ready', 'asleep', 'failed', 'ended']),

  // what the newest successful deploy ran, and null before the first one
  deployedCommit: z.string().nullable(),

  // the app's own origin, and null until a machine exists
  url: z.string().nullable(),
  failure: z.object({ step: z.string(), message: z.string() }).nullable(),
});
