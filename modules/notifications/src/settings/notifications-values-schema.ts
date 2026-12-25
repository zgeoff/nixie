import { z } from 'zod';
import { DAY_SECONDS, SHOWN_COUNTS_SECONDS } from '../constants.ts';

const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'write a time as two digits each, such as 22:00');

export const notificationsValuesSchema = z.object({
  // In your own zone. null: there are none.
  quietHours: z.strictObject({ from: clockTime, until: clockTime }).nullable(),

  // How long nixie waits for more before it tells you.
  batchSeconds: z.int().min(1).max(DAY_SECONDS),

  // How long after a page was last on screen an alert waits.
  presenceSeconds: z.int().min(SHOWN_COUNTS_SECONDS).max(DAY_SECONDS),
});
