import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { ENDS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { changedOutput } from './changed-output.ts';
import { readChanged } from './read-changed.ts';
import { MOVABLE_KINDS, readMovableReminder } from './read-movable-reminder.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { NO_NEXT_TIME, buildRefusalSchema } from './reminder-refusal.ts';

const skipOutput = changedOutput.extend({ skippedAtMs: field.time() });
const skipRefusal = buildRefusalSchema(MOVABLE_KINDS);

export function buildSkipReminder(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof skipOutput>,
  z.infer<typeof skipRefusal>
> {
  return {
    description:
      'Drops the next time of a reminder that repeats, and returns the time it dropped and the next 3 times. The times after it still come. Use it when {{ owner.name }} wants to skip one time, such as a class on a holiday. It refuses a one-time reminder, and one that was cancelled.',
    toolName: 'reminders_skip',
    input: reminderIDInput,
    content: [],
    output: skipOutput,
    refusal: skipRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readMovableReminder(tx, ports, input.reminderID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...ENDS_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Skip the next time of a reminder',
      fields: await readReminderFields(tx, ports, input.reminderID),
    }),

    // Later than that, the card would drop another time than the one it shows.
    expiresAtMs: async (input, tx) => {
      const [nextAtMs = null] = await ports.timers.readNext(tx.wired, input.reminderID, 1);

      return nextAtMs;
    },
    apply: async (tx, input) => {
      const found = await readMovableReminder(tx, ports, input.reminderID);

      if (found.kind === 'refused') {
        return found;
      }

      const skipped = await ports.timers.skip(tx.wired, input.reminderID);

      if (skipped.kind === 'not-pending') {
        return refuse(NO_NEXT_TIME);
      }

      await tx.withdrawQuestions({ type: REMINDER_SUBJECT_TYPE, id: input.reminderID });

      const changed = await readChanged(tx, ports, input.reminderID, found.content.when);

      return done({ ...changed, skippedAtMs: skipped.skippedMs });
    },
  };
}
