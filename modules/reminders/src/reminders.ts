import { makeDueHandler } from './delivery/make-due-handler.ts';
import { buildCancelReminder } from './operations/build-cancel-reminder.ts';
import { buildForgetReminder } from './operations/build-forget-reminder.ts';
import { buildListReminders } from './operations/build-list-reminders.ts';
import { buildRescheduleReminder } from './operations/build-reschedule-reminder.ts';
import { buildSetReminder } from './operations/build-set-reminder.ts';
import { reminderProjection } from './state/reminder-projection.ts';
import { REMINDER_SCHEMA } from './state/reminder-schema.ts';
import type { ReminderOptions, Reminders } from './types.ts';

// One-time reminders. timers arms and cancels each occurrence's timer; deliver hands a due
// occurrence to the receiver, in the timer's transaction.
export function reminders(options: ReminderOptions): Reminders {
  return {
    name: 'reminders',
    schema: REMINDER_SCHEMA,
    projections: [reminderProjection],
    operations: {
      'reminders.set': buildSetReminder(options.timers),
      'reminders.list': buildListReminders(),
      'reminders.reschedule': buildRescheduleReminder(options.timers),
      'reminders.cancel': buildCancelReminder(options.timers),
      'reminders.forget': buildForgetReminder(options.timers),
    },
    onDue: makeDueHandler(options.deliver),
  };
}
