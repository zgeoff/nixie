import { done, invalid, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { buildSetReminderInput } from '../inputs/build-set-reminder-input.ts';
import type { ReminderPorts, RemindersScope, SetReminderInput } from '../types.ts';
import { buildContentFields } from './build-content-fields.ts';
import { changedOutput } from './changed-output.ts';
import type { Changed } from './changed-output.ts';
import { findWhenIssue } from './find-when-issue.ts';
import { pickFirstTime } from './pick-first-time.ts';
import { readChanged } from './read-changed.ts';
import { readSetDestination } from './read-set-destination.ts';
import { PAST, buildRefusalSchema } from './reminder-refusal.ts';
import { toStoredContent } from './to-stored-content.ts';
import { writeReminderTimer } from './write-reminder-timer.ts';

const setRefusal = buildRefusalSchema(['past', 'destination-unavailable']);

// An approval that lands after the time is refused, never set in the past.
export function buildSetReminder(
  ports: ReminderPorts,
): Operation<RemindersScope, SetReminderInput, Changed, z.infer<typeof setRefusal>> {
  const addressing = ports.addressing;

  const delivery =
    addressing === undefined
      ? 'You receive its note in the conversation each time it comes.'
      : 'Each time it comes, everyone taking part in the named thread receives the note.';

  const notices =
    ports.notify === undefined
      ? ''
      : ' nixie sends its name to each phone that has notices on, after quiet hours when they hold, so write a name worth reading there.';

  return {
    description: `Sets a reminder that comes once or repeats, and returns its reminderID, its time in words and its next 3 times. ${delivery}${notices} Use it to remind someone, resume something you intend to do, or revisit a thought at a better time.`,
    toolName: 'reminders_set',
    input: buildSetReminderInput(addressing),
    content: ['name', 'note'],
    output: changedOutput,
    refusal: setRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      if (addressing !== undefined) {
        const result = await readSetDestination(tx.wired, addressing, input);

        if (result.kind === 'unavailable') {
          return invalid(['threadID'], result.reason);
        }
      }

      return (
        findWhenIssue(input.when, {
          nowMs: tx.nowMs,
          zone: await ports.readZone(tx.wired),
        }) ?? undefined
      );
    },
    impact: (input) => {
      if (addressing === undefined || input.threadID === undefined) {
        return CHANGES_REMINDER;
      }

      return {
        ...CHANGES_REMINDER,
        uses: [{ type: addressing.threadSubjectType, id: input.threadID }],
      };
    },
    describe: async (input, tx) => {
      const zone = await ports.readZone(tx.wired);

      return {
        sentence: 'Set a reminder',
        fields: [
          ...buildContentFields(input, {
            zone,
            nowMs: tx.nowMs,
            nextAtMs: pickFirstTime(input.when, tx.nowMs, zone),
            edited: ['name', 'note', 'when'],
          }),
          ...(input.threadID === undefined ? [] : [{ label: 'Thread', value: input.threadID }]),
        ],
      };
    },
    expiresAtMs: (input) => ('at' in input.when ? input.when.at : null),
    apply: async (tx, input) => {
      if ('at' in input.when && input.when.at <= tx.action.appliedAtMs) {
        return refuse(PAST);
      }

      const target =
        addressing === undefined ? null : await readSetDestination(tx.wired, addressing, input);

      if (target?.kind === 'unavailable') {
        return refuse({ kind: 'destination-unavailable', sentence: target.reason });
      }

      const reminder = tx.newSubject(REMINDER_SUBJECT_TYPE);

      await tx.append({
        kind: 'reminders.set',
        subject: reminder,
        payload: {
          ...toStoredContent(input),
          ...(target === null ? {} : { destination: { ...target.destination } }),
        },
      });

      await writeReminderTimer(tx, ports, reminder.id, input.when);

      const changed = await readChanged(tx, ports, reminder.id, input.when);

      return done(changed);
    },
  };
}
