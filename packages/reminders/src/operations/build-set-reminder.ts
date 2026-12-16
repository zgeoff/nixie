import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { parseSetReminderInput } from '../inputs/parse-set-reminder-input.ts';
import type { ReminderSetPayload, SetReminderInput, SetReminderOutput, Timers } from '../types.ts';
import { buildReminderTimer } from './build-reminder-timer.ts';
import { isInThePast } from './is-in-the-past.ts';

export function buildSetReminder(timers: Timers): Operation<SetReminderInput, SetReminderOutput> {
  return operation<SetReminderInput, SetReminderOutput>({
    parse: parseSetReminderInput,
    run(tx, input) {
      if (isInThePast(input.dueAtMs, tx.nowMs)) {
        return { kind: 'in-the-past', nowMs: tx.nowMs };
      }

      const payload: ReminderSetPayload = {
        reminderID: tx.newID(),
        occurrenceID: tx.newID(),
        ownerID: tx.actor.actorID,
        text: input.text,
        dueAtMs: input.dueAtMs,
      };

      tx.append({
        kind: 'reminders.set',
        subject: { type: REMINDER_SUBJECT_TYPE, id: payload.reminderID },
        payload: { ...payload },
      });

      timers.at(tx, buildReminderTimer(payload));

      return {
        kind: 'set',
        reminderID: payload.reminderID,
        occurrenceID: payload.occurrenceID,
        dueAtMs: payload.dueAtMs,
      };
    },
  });
}
