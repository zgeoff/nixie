import { z } from 'zod';

const clockTime = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'write a time as two digits each, such as 22:00');

export const notificationsValuesSchema = z.object({
  // In your own zone. null: there are none.
  quietHours: z.strictObject({ from: clockTime, until: clockTime }).nullable(),
});
