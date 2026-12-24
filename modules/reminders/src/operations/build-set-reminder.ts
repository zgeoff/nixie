import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { setReminderInput } from '../inputs/set-reminder-input.ts';
import type { ReminderSetPayload, ReminderTimers, RemindersScope } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { isInThePast } from './is-in-the-past.ts';

const setReminderOutput = z.object({
  kind: z.literal('set'),
  reminderID: field.id('reminders.reminder'),
  occurrenceID: z.string(),
  dueAtMs: field.time(),
});

const inThePast = z.object({ kind: z.literal('in-the-past'), nowMs: field.time() });

// An approval that lands after the due time is refused as in-the-past, never set in the past.
export function buildSetReminder(
  timers: ReminderTimers,
): Operation<
  RemindersScope,
  z.infer<typeof setReminderInput>,
  z.infer<typeof setReminderOutput>,
  z.infer<typeof inThePast>
> {
  return {
    description:
      'Sets a one-time reminder and returns its ID. When it comes due, you receive its text in the conversation. Use it to remind {{ owner.name }}, resume something you intend to do, or revisit a thought at a better time. A reminder comes once, so for something that repeats, use a tool that takes a when. A time that has passed comes back as in-the-past, with the time now.',
    toolName: 'reminders_set',
    input: setReminderInput,
    output: setReminderOutput,
    refusal: inThePast,
    check: (input, tx) =>
      isInThePast(input.dueAtMs, tx.nowMs)
        ? refuse({ kind: 'in-the-past', nowMs: tx.nowMs } as const)
        : undefined,
    impact: () => CHANGES_REMINDER,
    describe: (input) => ({
      sentence: 'Set a reminder',
      fields: [
        { label: 'Reminder', value: input.text, edit: { path: ['text'], kind: 'text' } },
        {
          label: 'Due',
          value: new Date(input.dueAtMs).toISOString(),
          edit: { path: ['dueAtMs'], kind: 'time' },
        },
      ],
    }),
    expiresAtMs: (input) => input.dueAtMs,
    apply: async (tx, input) => {
      const nowMs = tx.action.appliedAtMs;

      if (isInThePast(input.dueAtMs, nowMs)) {
        return refuse({ kind: 'in-the-past', nowMs } as const);
      }

      const subject = tx.newSubject(REMINDER_SUBJECT_TYPE);

      const payload: ReminderSetPayload = {
        reminderID: subject.id,
        occurrenceID: tx.newID(),
        ownerID: tx.action.actor.id,
        text: input.text,
        dueAtMs: input.dueAtMs,
      };

      await tx.append({ kind: 'reminders.set', subject, payload: { ...payload } });
      await timers.at(tx.wired, buildReminderTimer(payload));

      return done({
        kind: 'set',
        reminderID: subject.id,
        occurrenceID: payload.occurrenceID,
        dueAtMs: payload.dueAtMs,
      } as const);
    },
  };
}
