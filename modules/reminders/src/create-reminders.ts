import { defineFeature } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import { reminderDue } from './delivery/reminder-due.ts';
import { writeDueReminder } from './delivery/write-due-reminder.ts';
import { buildCancelReminder } from './operations/build-cancel-reminder.ts';
import { buildEditReminder } from './operations/build-edit-reminder.ts';
import { buildForgetReminder } from './operations/build-forget-reminder.ts';
import { buildListReminders } from './operations/build-list-reminders.ts';
import { buildSetReminder } from './operations/build-set-reminder.ts';
import { buildSkipReminder } from './operations/build-skip-reminder.ts';
import { buildSnoozeReminder } from './operations/build-snooze-reminder.ts';
import { REMINDER_MIGRATIONS } from './schema/reminder-migrations.ts';
import { readRemindersForUpgrade } from './state/read-reminders-for-upgrade.ts';
import { reminderProjection } from './state/reminder-projection.ts';
import { writeImportedReminder } from './state/write-imported-reminder.ts';
import type {
  ReminderDestination,
  ReminderOptions,
  RemindersScope,
  RemindersTables,
} from './types.ts';

// Reminders that come once or repeat. Each sets a time on the timers service, and comes to its thread
// as a message once it is due, in the timer's transaction. Each call builds its own kit, so every
// host installs a fresh reminders feature.
export function createReminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'rem', forget: 'never' } },
    migrations: REMINDER_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ due: reminderDue }),
      due: timers.use<RemindersScope>({ onDue: (tx, due) => ring(tx, due) }),
    },
  });

  const ring = (tx: WriteTx<RemindersScope>, due: DueTime): Promise<void> =>
    writeDueReminder(tx, due, {
      cancel: kit.uses.due.cancel,
      deliver: kit.uses.messages.deliver,
      threadID: options.threadID,
      readZone: options.readZone,
      ...(options.notify === undefined ? {} : { notify: options.notify }),
      ...(options.addressing === undefined ? {} : { addressing: options.addressing }),
    });

  const ports = { ...options, timers: kit.uses.due };

  const feature = kit.feature({
    about: 'set and change reminders for anything owed by a time.',
    operations: {
      'reminders.set': kit.operation(buildSetReminder(ports)),
      'reminders.edit': kit.operation(buildEditReminder(ports)),
      'reminders.skip': kit.operation(buildSkipReminder(ports)),
      'reminders.snooze': kit.operation(buildSnoozeReminder(ports)),
      'reminders.cancel': kit.operation(buildCancelReminder(ports)),
      'reminders.list': kit.operation(buildListReminders(ports)),
      'reminders.forget': kit.operation(buildForgetReminder(ports)),
    },
    projections: [kit.projection(reminderProjection)],
  });

  return {
    feature,
    importReminder: kit.port((tx, input: Parameters<typeof writeImportedReminder>[2]) =>
      writeImportedReminder(tx, kit.uses.due, input),
    ),
    bindLegacyReminders: kit.port(async (tx, destination: ReminderDestination) => {
      for (const entry of await readRemindersForUpgrade(tx, destination)) {
        await tx.append({
          kind: 'reminders.destination-imported',
          subject: { type: 'reminders.reminder', id: entry.reminderID },
          payload: { ...destination },
        });
      }
    }),
  };
}
