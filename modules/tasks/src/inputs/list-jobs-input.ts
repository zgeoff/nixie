import { z } from 'zod';

export const listJobsInput = z.object({
  include: z
    .enum(['scheduled', 'all'], { error: 'set include to scheduled or all, or leave it out' })
    .optional()
    .describe('scheduled (the default) or all.'),
});
