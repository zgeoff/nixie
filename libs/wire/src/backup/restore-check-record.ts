import { z } from 'zod';

// nixie's record of its newest restore check. It sits in the staging folder beside the
// `restore-check` folder, because nixie removes that folder when a check ends.
export const restoreCheckRecordSchema = z
  .strictObject({
    format: z.literal(1),
    requestedAt: z.int().nonnegative(),
    state: z.enum(['requested', 'passed', 'failed']),
    finishedAt: z.int().nonnegative().nullable(),

    // why a failed check failed
    detail: z.string().min(1).nullable(),
  })
  .readonly()
  .refine((record) => (record.state === 'requested') === (record.finishedAt === null), {
    message: 'a requested check has no finish time, and a finished one has its finish time',
    path: ['finishedAt'],
  })
  .refine((record) => (record.state === 'failed') === (record.detail !== null), {
    message: 'a failed check names its reason, and no other check does',
    path: ['detail'],
  });

export type RestoreCheckRecord = z.infer<typeof restoreCheckRecordSchema>;
