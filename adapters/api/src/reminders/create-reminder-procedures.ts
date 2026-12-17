// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { z } from 'zod';
import { apiImplementer } from '../api-implementer.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';

// The shapes reminders' operations answer, read at the port, so a change there fails loudly here.
const listedSchema = z.array(
  z.object({
    reminderID: z.string(),
    text: z.string(),
    dueAtMs: z.int(),
    state: z.enum(['scheduled', 'waiting', 'failing', 'delivered', 'cancelled']),
    createdAtMs: z.int(),
    settledAtMs: z.int().nullable(),
  }),
);

const cancelledSchema = z.object({
  kind: z.enum(['cancelled', 'already-cancelled', 'not-found', 'delivered']),
});

export function createReminderProcedures(ports: APIPorts) {
  return {
    list: apiImplementer.reminders.list.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);
      const include = options.input.include;
      const listInput = include === undefined ? {} : { include };

      const listed = await ports.callAs(owner)('reminders.list', listInput);

      return { reminders: listedSchema.parse(readDone(listed, errors)) };
    }),

    cancel: apiImplementer.reminders.cancel.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const cancelled = await ports.callAs(owner)('reminders.cancel', {
        reminderID: options.input.reminderID,
      });

      const value = cancelledSchema.parse(readDone(cancelled, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      if (value.kind === 'delivered') {
        throw errors.NOT_ACTIVE({ data: { state: 'delivered' } });
      }

      return { state: value.kind };
    }),
  };
}
