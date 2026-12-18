import { defineFeature } from '@heynixie/kernel';
import { messages } from '@heynixie/threads';
import { REMINDER_MESSAGES } from './delivery/reminder-messages.ts';
import { writeDueReminder } from './delivery/write-due-reminder.ts';
import { buildCancelReminder } from './operations/build-cancel-reminder.ts';
import { buildForgetReminder } from './operations/build-forget-reminder.ts';
import { buildListReminders } from './operations/build-list-reminders.ts';
import { buildRescheduleReminder } from './operations/build-reschedule-reminder.ts';
import { buildSetReminder } from './operations/build-set-reminder.ts';
import { REMINDER_MIGRATIONS } from './schema/reminder-migrations.ts';
import { reminderProjection } from './state/reminder-projection.ts';
import type { DueHandler, ReminderOptions, RemindersTables } from './types.ts';

// One-time reminders. timers arms and cancels each occurrence's timer, and a due occurrence
// reaches the home thread in the timer's transaction. Each call builds its own kit, so every host
// installs a fresh reminders feature.
export function reminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'r' } },
    migrations: REMINDER_MIGRATIONS,
    uses: { threads: messages(REMINDER_MESSAGES) },
  });

  const feature = kit.feature({
    operations: {
      'reminders.set': kit.operation(buildSetReminder(options.timers)),
      'reminders.list': kit.operation(buildListReminders(options.seesAll)),
      'reminders.reschedule': kit.operation(
        buildRescheduleReminder(options.timers, options.seesAll),
      ),
      'reminders.cancel': kit.operation(buildCancelReminder(options.timers, options.seesAll)),
      'reminders.forget': kit.operation(buildForgetReminder(options.seesAll)),
    },
    projections: [kit.projection(reminderProjection)],
  });

  // The distribution passes it to scheduling as the handler for topic 'reminders'.
  const onDue: DueHandler = kit.port((tx, due) =>
    writeDueReminder(tx, due, async (item) => {
      const delivered = await kit.uses.threads.deliver(tx.wired, options.homeThreadID, 'due', {
        key: item.key,
        value: { text: item.text },
        copies: [item.source],
        wake: true,
      });

      return delivered.kind === 'accepted'
        ? { kind: 'accepted', receipt: delivered.messageID }
        : { kind: 'wait', reason: `the thread ${options.homeThreadID} is not open` };
    }),
  );

  return { feature, onDue };
}
