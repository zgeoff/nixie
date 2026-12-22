import { defineFeature } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { timers } from '@heynixie/timers';
import type { DueResult, DueTime } from '@heynixie/timers';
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

// One-time reminders. Each occurrence sets a time on the timers service; deliver hands a due
// occurrence to the receiver, in the timer's transaction. Each call builds its own kit, so every
// host installs a fresh reminders feature.
export function createReminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'rem' } },
    migrations: REMINDER_MIGRATIONS,
    uses: { due: timers.use<RemindersScope>({ onDue: (tx, due) => ring(tx, due) }) },
  });

  const receive = kit.port(runReceiver);

  const ring = (tx: WriteTx<RemindersScope>, due: DueTime): Promise<DueResult> =>
    writeDueReminder(tx, due, {
      deliver: (wired, item) => receive(wired, options.deliver, item),
      zone: options.readZone(),
    });

  const due = kit.uses.due;

  const feature = kit.feature({
    operations: {
      'reminders.set': kit.operation(buildSetReminder(due)),
      'reminders.list': kit.operation(buildListReminders(options.seesAll)),
      'reminders.reschedule': kit.operation(buildRescheduleReminder(due, options.seesAll)),
      'reminders.cancel': kit.operation(buildCancelReminder(due, options.seesAll)),
      'reminders.forget': kit.operation(buildForgetReminder(options.seesAll)),
    },
    projections: [kit.projection(reminderProjection)],
  });

  return { feature };
}
