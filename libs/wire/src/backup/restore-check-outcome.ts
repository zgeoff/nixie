import { z } from 'zod';

export const restoreCheckOutcomeSchema = z
  .strictObject({
    format: z.literal(1),

    // the `requestedAt` of the request that this outcome answers
    requestedAt: z.int().nonnegative(),
    writtenAt: z.int().nonnegative(),
    status: z.enum(['fetched', 'failed']),

    // the step of the fetch that failed
    step: z.string().min(1).nullable(),
  })
  .readonly()
  .refine((outcome) => (outcome.status === 'failed') === (outcome.step !== null), {
    message: 'a failed outcome names its step, and a fetched one names none',
    path: ['step'],
  });

export type RestoreCheckOutcome = z.infer<typeof restoreCheckOutcomeSchema>;
