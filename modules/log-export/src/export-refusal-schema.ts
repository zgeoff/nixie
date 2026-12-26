import { z } from 'zod';

export const exportRefusalSchema = z.object({
  reason: z.enum(['not-absolute', 'path-exists', 'no-parent', 'path-reserved', 'unwritable']),
  detail: z.string(),
});
