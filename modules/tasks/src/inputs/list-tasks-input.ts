import { z } from 'zod';

export const listTasksInput = z.object({
  include: z
    .enum(['running', 'all'], { error: 'set include to running or all, or leave it out' })
    .optional()
    .describe('running (the default) or all.'),
});
