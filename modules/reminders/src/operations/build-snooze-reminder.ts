import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { ENDS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { formatDueTime } from '../delivery/format-due-time.ts';
import { snoozeReminderInput } from '../inputs/snooze-reminder-input.ts';
import { pickReminderZone } from '../state/pick-reminder-zone.ts';
import type { ReminderContent, ReminderPorts, RemindersScope } from '../types.ts';
import { changedOutput } from './changed-output.ts';
import type { Changed } from './changed-output.ts';
import { SNOOZE_KINDS, pickSnoozeRefusal } from './pick-snooze-refusal.ts';
import { readChanged } from './read-changed.ts';
import { readMovableReminder } from './read-movable-reminder.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import type { Found } from './read-waiting-reminder.ts';
import { buildRefusalSchema } from './reminder-refusal.ts';

const snoozeRefusal = buildRefusalSchema(SNOOZE_KINDS);

type SnoozeInput = z.infer<typeof snoozeReminderInput>;

export function buildSnoozeReminder(
  ports: ReminderPorts,
): Operation<RemindersScope, SnoozeInput, Changed, z.infer<typeof snoozeRefusal>> {
  return {
    description:
      'Moves the next time of a reminder that repeats to a later time, and returns the next 3 times. The schedule stays as it is. Use it when {{ owner.name }} says "later" to a reminder that repeats. To move a one-time reminder, use reminders_edit. It refuses a one-time reminder, and one that was cancelled.',
    toolName: 'reminders_snooze',
    input: snoozeReminderInput,
    content: [],
    output: changedOutput,
    refusal: snoozeRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const found = await readSnoozedReminder(tx, ports, input);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...ENDS_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => {
      const fields = await readReminderFields(tx, ports, input.reminderID);
      const zone = await ports.readZone(tx.wired);

      return {
        sentence: 'Snooze a reminder',
        fields: [
          ...fields,
          { label: 'New time', value: formatDueTime(input.untilMs, zone, tx.nowMs) },
        ],
      };
    },

    // Later than either, it could move another time than the one it shows, or into the past.
    expiresAtMs: async (input, tx) => {
      const [nextAtMs = input.untilMs] = await ports.timers.readNext(tx.wired, input.reminderID, 1);

      return Math.min(nextAtMs, input.untilMs);
    },
    apply: async (tx, input) => {
      const found = await readSnoozedReminder(tx, ports, input);

      if (found.kind === 'refused') {
        return found;
      }

      const moved = await ports.timers.postpone(tx.wired, input.reminderID, input.untilMs);

      if (moved.kind !== 'postponed') {
        const userZone = await ports.readZone(tx.wired);

        return refuse(pickSnoozeRefusal(moved, pickReminderZone(found.content.when, userZone)));
      }

      await tx.withdrawQuestions({ type: REMINDER_SUBJECT_TYPE, id: input.reminderID });

      const changed = await readChanged(tx, ports, input.reminderID, found.content.when);

      return done(changed);
    },
  };
}

// The repeat whose next time can move to the time asked for, or the refusal to hand back.
async function readSnoozedReminder(
  tx: ReadTx<RemindersScope>,
  ports: ReminderPorts,
  input: SnoozeInput,
): Promise<Found<{ readonly content: ReminderContent }, (typeof SNOOZE_KINDS)[number]>> {
  const found = await readMovableReminder(tx, ports, input.reminderID);

  if (found.kind === 'refused') {
    return found;
  }

  const refusal = await ports.timers.checkPostpone(tx.wired, input.reminderID, input.untilMs);

  if (refusal === null) {
    return found;
  }

  const userZone = await ports.readZone(tx.wired);

  const zone = pickReminderZone(found.content.when, userZone);

  return { kind: 'refused', refusal: pickSnoozeRefusal(refusal, zone) };
}
