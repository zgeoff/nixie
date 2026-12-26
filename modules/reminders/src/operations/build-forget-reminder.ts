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

  // a damaged record hid what it links to, so something that quotes the reminder may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const forgetRefusal = buildRefusalSchema(['not-found']);

// Erases every event about the reminder, with each copy that names it, such as the messages it
// delivered and its timer's events, so a pending timer goes with it.
export function buildForgetReminder(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof forgetReminderOutput>,
  z.infer<typeof forgetRefusal>
> {
  return {
    description:
      'Forgets a reminder: erases its words, its history and the messages it delivered. Nothing ' +
      'can bring it back.',
    input: reminderIDInput,
    content: [],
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

      const erased = await tx.forget({ type: REMINDER_SUBJECT_TYPE, id: row.reminder_id });

      return done({
        kind: 'forgotten',
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      } as const);
    },
  };
}
