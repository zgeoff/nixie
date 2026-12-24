import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_REMINDER, IN_THE_PAST_TEXT, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { rescheduleReminderInput } from '../inputs/reschedule-reminder-input.ts';
import type { ReminderOptions, ReminderRow, ReminderTimers, RemindersScope } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { isInThePast } from './is-in-the-past.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { readVisibleReminder } from './read-visible-reminder.ts';
import type { ActorTx } from './read-visible-reminder.ts';
import { toReminderID } from './to-reminder-id.ts';

const rescheduleReminderOutput = z.object({
  kind: z.literal('rescheduled'),
  reminderID: field.id('reminders.reminder'),
  occurrenceID: z.string(),
  dueAtMs: field.time(),
});

const rescheduleRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('in-the-past'), nowMs: field.time() }),
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('delivered') }),
  z.object({ kind: z.literal('cancelled') }),
]);

type RescheduleRefusal = z.infer<typeof rescheduleRefusal>;

// Keeps the occurrence ID: the occurrence was never accepted, so its delivery key is still unused.
export function buildRescheduleReminder(
  timers: ReminderTimers,
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof rescheduleReminderInput>,
  z.infer<typeof rescheduleReminderOutput>,
  RescheduleRefusal
> {
  return {
    description:
      'Moves a reminder that is still to come, and returns its new due time. Use it when {{ owner.name }} wants a reminder at another time. To change its words, cancel it and set a new one. It refuses a reminder that already came or was cancelled.',
    toolName: 'reminders_reschedule',
    input: rescheduleReminderInput,
    output: rescheduleReminderOutput,
    refusal: rescheduleRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'in-the-past' }, () => IN_THE_PAST_TEXT)
        .with(
          { kind: 'not-found' },
          () => 'No reminder has that ID. List them with reminders_list.',
        )
        .with(
          { kind: 'delivered' },
          () => "That reminder already came, so it can't move. Set a new one with reminders_set.",
        )
        .with(
          { kind: 'cancelled' },
          () => "That reminder was cancelled, so it can't move. Set a new one with reminders_set.",
        )
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readMovable(tx, input, tx.nowMs, seesAll);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Move a reminder',
      fields: [
        ...(await readReminderFields(tx, input.reminderID)),
        {
          label: 'New time',
          value: new Date(input.dueAtMs).toISOString(),
          edit: { path: ['dueAtMs'], kind: 'time' },
        },
      ],
    }),
    expiresAtMs: (input) => input.dueAtMs,
    apply: async (tx, input) => {
      const found = await readMovable(tx, input, tx.action.appliedAtMs, seesAll);

      if (found.kind === 'refused') {
        return found;
      }

      const row = found.row;
      const subject = { type: REMINDER_SUBJECT_TYPE, id: row.reminder_id } as const;

      await tx.append({
        kind: 'reminders.rescheduled',
        subject,
        payload: { occurrenceID: row.occurrence_id, dueAtMs: input.dueAtMs },
      });

      await tx.withdrawQuestions(subject);

      await timers.at(
        tx.wired,
        buildReminderTimer({
          reminderID: row.reminder_id,
          occurrenceID: row.occurrence_id,
          dueAtMs: input.dueAtMs,
        }),
      );

      return done({
        kind: 'rescheduled' as const,
        reminderID: toReminderID(row.reminder_id),
        occurrenceID: row.occurrence_id,
        dueAtMs: input.dueAtMs,
      });
    },
  };
}

type Movable =
  | { readonly kind: 'found'; readonly row: ReminderRow }
  | { readonly kind: 'refused'; readonly refusal: RescheduleRefusal };

async function readMovable(
  tx: ActorTx,
  input: z.infer<typeof rescheduleReminderInput>,
  nowMs: number,
  seesAll: ReminderOptions['seesAll'],
): Promise<Movable> {
  const row = await readVisibleReminder(tx, input.reminderID, seesAll);

  if (row === undefined) {
    return refuse({ kind: 'not-found' });
  }

  if (row.state === 'delivered' || row.state === 'cancelled') {
    return refuse({ kind: row.state });
  }

  return isInThePast(input.dueAtMs, nowMs)
    ? refuse({ kind: 'in-the-past', nowMs })
    : { kind: 'found', row };
}
