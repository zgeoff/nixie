import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CANCELS_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { reminderIDInput } from '../inputs/reminder-id-input.ts';
import type { ReminderOptions, ReminderRow, ReminderTimers, RemindersScope } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';
import type { ActorTx } from './read-visible-reminder.ts';

const cancelReminderOutput = z.object({ kind: z.literal('cancelled') });

const cancelRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('delivered') }),
  z.object({ kind: z.literal('already-cancelled') }),
]);

// Stops delivery and keeps the reminder, its text and its history. reminders.forget erases them.
export function buildCancelReminder(
  timers: ReminderTimers,
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof reminderIDInput>,
  z.infer<typeof cancelReminderOutput>,
  z.infer<typeof cancelRefusal>
> {
  return {
    description:
      'Cancels a reminder that is still to come. Use it when {{ owner.name }} no longer wants it. To move it instead, use reminders_reschedule. A reminder that already came or was cancelled stays as it is.',
    toolName: 'reminders_cancel',
    input: reminderIDInput,
    output: cancelReminderOutput,
    refusal: cancelRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'not-found' }, () => 'No reminder has that ID.')
        .with({ kind: 'delivered' }, () => "That reminder already came, so it can't be cancelled.")
        .with({ kind: 'already-cancelled' }, () => 'That reminder is cancelled already.')
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readCancellable(tx, input.reminderID, seesAll);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CANCELS_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Cancel a reminder',
      fields: await readReminderFields(tx, input.reminderID),
    }),
    apply: async (tx, input) => {
      const found = await readCancellable(tx, input.reminderID, seesAll);

      if (found.kind === 'refused') {
        return found;
      }

      const row = found.row;
      const subject = { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id } as const;

      await timers.cancel(
        tx.wired,
        buildReminderTimer({
          reminderID: row.reminder_id,
          occurrenceID: row.occurrence_id,
          dueAtMs: row.due_at_ms,
        }).key,
      );

      await tx.append({
        kind: 'reminders.cancelled',
        subject,
        copies: [],
        payload: { occurrenceID: row.occurrence_id },
      });

      await tx.withdrawQuestions(subject);

      return done({ kind: 'cancelled' } as const);
    },
  };
}

type Cancellable =
  | { readonly kind: 'found'; readonly row: ReminderRow }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof cancelRefusal> };

async function readCancellable(
  tx: ActorTx,
  reminderID: string,
  seesAll: ReminderOptions['seesAll'],
): Promise<Cancellable> {
  const row = await readVisibleReminder(tx, reminderID, seesAll);

  if (row === undefined) {
    return refuse({ kind: 'not-found' });
  }

  return match(row.state)
    .returnType<Cancellable>()
    .with('scheduled', () => ({ kind: 'found', row }))
    .with('delivered', () => refuse({ kind: 'delivered' }))
    .with('cancelled', () => refuse({ kind: 'already-cancelled' }))
    .exhaustive();
}
