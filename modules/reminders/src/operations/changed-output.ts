import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const changedOutput = z.strictObject({
  reminderID: field.id('reminders.reminder'),
  timing: z.string(),

  // Local time with its offset, in the zone the schedule names, or in the user's.
  next: z.array(z.string()),
});

export type Changed = z.infer<typeof changedOutput>;
