import { z } from 'zod';
import { called } from '../signed-in.ts';

const reminderSchema = z.object({
  reminderID: z.string(),
  text: z.string(),
  dueAtMs: z.int(),

  // waiting: the conversation asked to wait. failing: the delivery threw, and nixie retries it.
  state: z.enum(['scheduled', 'waiting', 'failing', 'delivered', 'cancelled']),
  createdAtMs: z.int(),
  settledAtMs: z.int().nullable(),
});

export const remindersContract = {
  // upcoming, the default, leaves out delivered and cancelled reminders.
  list: called
    .input(z.object({ include: z.enum(['upcoming', 'all']).optional() }))
    .output(z.object({ reminders: z.array(reminderSchema) })),

  cancel: called
    .errors({
      NOT_FOUND: { message: 'No reminder has this ID' },
      NOT_ACTIVE: {
        message: 'The reminder was already delivered',
        data: z.object({ state: z.literal('delivered') }),
      },
    })
    .input(z.object({ reminderID: z.string().min(1).max(200) }))
    .output(z.object({ state: z.enum(['cancelled', 'already-cancelled']) })),
};
