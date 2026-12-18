import { defineFeature } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { timer } from '@heynixie/scheduling';
import type { DueResult, DueTime } from '@heynixie/scheduling';
import { runReceiver } from './delivery/run-receiver.ts';
import { writeDueReminder } from './delivery/write-due-reminder.ts';
import { buildCancelReminder } from './operations/build-cancel-reminder.ts';
import { buildForgetReminder } from './operations/build-forget-reminder.ts';
import { buildListReminders } from './operations/build-list-reminders.ts';
import { buildRescheduleReminder } from './operations/build-reschedule-reminder.ts';
import { buildSetReminder } from './operations/build-set-reminder.ts';
import { REMINDER_MIGRATIONS } from './schema/reminder-migrations.ts';
import { reminderProjection } from './state/reminder-projection.ts';
import type { ReminderOptions, RemindersScope, RemindersTables } from './types.ts';

// One-time reminders. Each occurrence arms a timer of the timers service; deliver hands a due
// occurrence to the receiver, in the timer's transaction. Each call builds its own kit, so every
// host installs a fresh reminders feature.
export function reminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'r' } },
    migrations: REMINDER_MIGRATIONS,
    uses: { due: timer<RemindersScope>((tx, due) => handleDue(tx, due)) },
  });

  const receive = kit.port(runReceiver);

  const handleDue = (tx: WriteTx<RemindersScope>, due: DueTime): Promise<DueResult> =>
    writeDueReminder(tx, due, (wired, item) => receive(wired, options.deliver, item));

  const timers = kit.uses.due;

  const feature = kit.feature({
    operations: {
      'reminders.set': kit.operation(buildSetReminder(timers)),
      'reminders.list': kit.operation(buildListReminders(options.seesAll)),
      'reminders.reschedule': kit.operation(buildRescheduleReminder(timers, options.seesAll)),
      'reminders.cancel': kit.operation(buildCancelReminder(timers, options.seesAll)),
      'reminders.forget': kit.operation(buildForgetReminder(options.seesAll)),
    },
    projections: [kit.projection(reminderProjection)],
  });

  return { feature };
}
