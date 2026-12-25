import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const changedOutput = z.strictObject({
  reminderID: field.id('reminders.reminder'),
  timing: z.string(),
  nextAtMs: z.array(field.time()),
});

export type Changed = z.infer<typeof changedOutput>;
