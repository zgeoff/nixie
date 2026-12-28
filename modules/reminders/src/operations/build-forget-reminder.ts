import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ENDS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { NOT_FOUND, buildRefusalSchema } from './reminder-refusal.ts';

const forgetReminderOutput = z.object({
  kind: z.literal('forgotten'),
});

const forgetRefusal = buildRefusalSchema(['not-found']);

export function buildForgetReminder(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof forgetReminderOutput>,
  z.infer<typeof forgetRefusal>
> {
  return {
    description: 'Forgets a reminder and stops its schedule. Messages already delivered stay.',
    input: reminderIDInput,
    content: [],
    sources: () => [],
    output: forgetReminderOutput,
    refusal: forgetRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    impact: (input) => ({
      ...ENDS_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Forget a reminder',
      fields: await readReminderFields(tx, ports, input.reminderID),
    }),
    apply: async (tx, input) => {
      const row = await readReminderRow(tx, input.reminderID);

      if (row === undefined) {
        return refuse(NOT_FOUND);
      }

      await ports.timers.cancel(tx.wired, input.reminderID);
      await tx.forget({ type: REMINDER_SUBJECT_TYPE, id: row.reminder_id });

      return done({
        kind: 'forgotten',
      } as const);
    },
  };
}
