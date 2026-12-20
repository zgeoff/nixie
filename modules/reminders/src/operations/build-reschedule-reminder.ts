import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { rescheduleReminderInput } from '../inputs/reschedule-reminder-input.ts';
import type { ReminderOptions, ReminderTimers, RemindersScope } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { isInThePast } from './is-in-the-past.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';
import { toReminderID } from './to-reminder-id.ts';

const rescheduleReminderOutput = z.object({
  kind: z.literal('rescheduled'),
  reminderID: field.id('reminders.reminder'),
  occurrenceID: z.string(),
  dueAtMs: field.time(),
});

const rescheduleRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('in-the-past'), nowMs: field.time() }),
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('delivered') }),
  z.object({ kind: z.literal('cancelled') }),
]);

type RescheduleRefusal = z.infer<typeof rescheduleRefusal>;

// Keeps the occurrence ID: the occurrence was never accepted, so its delivery key is still unused.
// A waiting or failing reminder goes back to scheduled, which is how the owner recovers one.
export function buildRescheduleReminder(
  timers: ReminderTimers,
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof rescheduleReminderInput>,
  z.infer<typeof rescheduleReminderOutput>,
  RescheduleRefusal
> {
  return {
    description:
      'Moves a reminder that is still to come to another time, and returns its new due time. ' +
      'Use it when the owner wants a reminder moved. A reminder that came or was cancelled ' +
      'cannot move, and a time that has passed comes back as in-the-past.',
    toolName: 'reminders_reschedule',
    input: rescheduleReminderInput,
    output: rescheduleReminderOutput,
    refusal: rescheduleRefusal,
    impact: () => CHANGES_REMINDER,
    describe: async (input, tx) => ({
      sentence: 'Move a reminder',
      fields: [
        ...(await readReminderFields(tx, input.reminderID)),
        {
          label: 'New time',
          value: new Date(input.dueAtMs).toISOString(),
          edit: { path: ['dueAtMs'], kind: 'time' },
        },
      ],
    }),
    expiresAtMs: (input) => input.dueAtMs,
    apply: async (tx, input) => {
      const row = await readVisibleReminder(tx, input.reminderID, seesAll);

      if (row === undefined) {
        return refuse({ kind: 'not-found' } as const);
      }

      const nowMs = tx.action.appliedAtMs;

      if (row.state === 'delivered' || row.state === 'cancelled') {
        return refuse<RescheduleRefusal>({ kind: row.state });
      }

      if (isInThePast(input.dueAtMs, nowMs)) {
        return refuse<RescheduleRefusal>({ kind: 'in-the-past', nowMs });
      }

      await tx.append({
        kind: 'reminders.rescheduled',
        subject: { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id },
        payload: { occurrenceID: row.occurrence_id, dueAtMs: input.dueAtMs },
      });

      await timers.at(
        tx.wired,
        buildReminderTimer({
          reminderID: row.reminder_id,
          occurrenceID: row.occurrence_id,
          dueAtMs: input.dueAtMs,
        }),
      );

      return done({
        kind: 'rescheduled' as const,
        reminderID: toReminderID(row.reminder_id),
        occurrenceID: row.occurrence_id,
        dueAtMs: input.dueAtMs,
      });
    },
  };
}
