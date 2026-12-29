import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { setReminderInput } from '../inputs/set-reminder-input.ts';
import type { ReminderPorts, RemindersScope } from '../types.ts';
import { buildContentFields } from './build-content-fields.ts';
import { changedOutput } from './changed-output.ts';
import type { Changed } from './changed-output.ts';
import { findWhenIssue } from './find-when-issue.ts';
import { pickFirstTime } from './pick-first-time.ts';
import { readChanged } from './read-changed.ts';
import { PAST, buildRefusalSchema } from './reminder-refusal.ts';
import { toStoredContent } from './to-stored-content.ts';
import { writeReminderTimer } from './write-reminder-timer.ts';

const setRefusal = buildRefusalSchema(['past']);

// An approval that lands after the time is refused, never set in the past.
export function buildSetReminder(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof setReminderInput>,
  Changed,
  z.infer<typeof setRefusal>
> {
  return {
    description:
      'Sets a reminder that comes once or repeats, and returns its reminderID, its time in words and its next 3 times. Each time it comes, you receive its note in the conversation, and nixie sends its name to each phone that has notices on, after quiet hours when they hold, so write a name worth reading there. Use it to remind someone, to resume something you intend to do, or to revisit a thought at a better time.',
    toolName: 'reminders_set',
    input: setReminderInput,
    content: ['name', 'note'],
    output: changedOutput,
    refusal: setRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) =>
      findWhenIssue(input.when, {
        nowMs: tx.nowMs,
        zone: await ports.readZone(tx.wired),
        minGapMinutes: ports.minGapMinutes,
      }) ?? undefined,
    impact: () => CHANGES_REMINDER,
    describe: async (input, tx) => {
      const zone = await ports.readZone(tx.wired);

      return {
        sentence: 'Set a reminder',
        fields: buildContentFields(input, {
          zone,
          nowMs: tx.nowMs,
          nextAtMs: pickFirstTime(input.when, tx.nowMs, zone),
          edited: ['name', 'note', 'when'],
        }),
      };
    },
    expiresAtMs: (input) => ('at' in input.when ? input.when.at : null),
    apply: async (tx, input) => {
      if ('at' in input.when && input.when.at <= tx.action.appliedAtMs) {
        return refuse(PAST);
      }

      const reminder = tx.newSubject(REMINDER_SUBJECT_TYPE);

      await tx.append({
        kind: 'reminders.set',
        subject: reminder,
        payload: toStoredContent(input),
      });

      await writeReminderTimer(tx, ports, reminder.id, input.when);

      const changed = await readChanged(tx, ports, reminder.id, input.when);

      return done(changed);
    },
  };
}
