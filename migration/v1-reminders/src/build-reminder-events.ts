import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type {
  ReminderCancelledPayload,
  ReminderDeliveredPayload,
  ReminderSetPayload,
} from '@heynixie/reminders';
import {
  REMINDER_SUBJECT_TYPE,
  REMINDER_TIMER_TOPIC,
  buildReminderTimer,
  parseReminderEvent,
} from '@heynixie/reminders';
import { buildTimerSetDraft } from '@heynixie/timers';
import { match } from 'ts-pattern';
import type { ImportedReminder } from './types.ts';

export interface EventIdentity {
  readonly actors: {
    readonly ownerID: string;
    readonly assistantID: string;
    readonly systemID: string;
  };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;
}

export interface ReminderEvents {
  readonly occurrenceID: string;
  readonly records: readonly ImportRecord[];
}

// A pending occurrence gets reminders.set and its timer at the original due time; a spent one gets
// its ending and no timer. The set copies the reminder's v1 records and names its v1 setter as actor.
// The assistant owns every one, as v1's model listed and managed them all. A cancel is the system's.
export function buildReminderEvents(
  reminder: ImportedReminder,
  identity: EventIdentity,
): ReminderEvents {
  const occurrenceID = identity.newID();
  const subject = { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID };

  const setActorID =
    reminder.setBy === 'assistant' ? identity.actors.assistantID : identity.actors.systemID;

  const setCauses = [
    reminder.setSequence,
    ...(reminder.updateSequence === null ? [] : [reminder.updateSequence]),
  ];

  const setPayload: ReminderSetPayload = {
    reminderID: reminder.reminderID,
    occurrenceID,
    ownerID: identity.actors.assistantID,
    text: reminder.text,
    dueAtMs: reminder.dueAtMs,
  };

  const set: ImportRecord = {
    eventID: identity.newID(),
    atMs: reminder.setAtMs,
    actorID: setActorID,
    kind: 'reminders.set',
    subject,
    shortID: reminder.shortID,
    references: [
      ...buildCauses(setCauses, identity),
      ...reminder.sourceSequences.map((sequence) => ({
        role: 'copied-from',
        target: { type: 'event', id: identity.eventIDOf(sequence) },
      })),
    ],
    content: { kind: 'present', payload: toJsonObject(setPayload) },
  };

  const ending = match(reminder.occurrence)
    .with({ kind: 'pending' }, () => {
      const timer = buildReminderTimer({
        reminderID: reminder.reminderID,
        occurrenceID,
        dueAtMs: reminder.dueAtMs,
      });

      // The stored key starts with the feature's name, as the timers service writes it.
      const draft = buildTimerSetDraft({
        ...timer,
        key: `${REMINDER_TIMER_TOPIC}/${timer.key}`,
        topic: REMINDER_TIMER_TOPIC,
      });

      return {
        eventID: identity.newID(),
        atMs: reminder.setAtMs,
        actorID: setActorID,
        kind: draft.kind,
        subject: draft.subject,
        references: [...(draft.references ?? []), ...buildCauses(setCauses, identity)],
        content: { kind: 'present', payload: draft.payload },
      } satisfies ImportRecord;
    })
    .with({ kind: 'delivered' }, (occurrence) => {
      const payload: ReminderDeliveredPayload = { occurrenceID, receipt: null, attempt: 1 };

      return {
        eventID: identity.newID(),
        atMs: occurrence.deliveredAtMs,
        actorID: identity.actors.systemID,
        kind: 'reminders.delivered',
        subject,
        references: buildCauses([occurrence.firedSequence], identity),
        content: { kind: 'present', payload: toJsonObject(payload) },
      } satisfies ImportRecord;
    })
    .with({ kind: 'skipped' }, (occurrence) => {
      const payload: ReminderCancelledPayload = { occurrenceID };

      return {
        eventID: identity.newID(),
        atMs: occurrence.skippedAtMs,
        actorID: identity.actors.systemID,
        kind: 'reminders.cancelled',
        subject,
        references: buildCauses([occurrence.skippedSequence], identity),
        content: { kind: 'present', payload: toJsonObject(payload) },
      } satisfies ImportRecord;
    })
    .with({ kind: 'cancelled' }, (occurrence) => {
      const payload: ReminderCancelledPayload = { occurrenceID };

      return {
        eventID: identity.newID(),
        atMs: occurrence.cancelledAtMs,
        actorID: identity.actors.systemID,
        kind: 'reminders.cancelled',
        subject,
        references: buildCauses([occurrence.cancelSequence], identity),
        content: { kind: 'present', payload: toJsonObject(payload) },
      } satisfies ImportRecord;
    })
    .exhaustive();

  for (const record of [set, ending]) {
    if (record.kind.startsWith('reminders.') && record.content.kind === 'present') {
      const parsed = parseReminderEvent(record.kind, record.content.payload);

      if (parsed.kind === 'invalid') {
        throw new Error(
          `the reminder importer built an event that reminders refuses: ${parsed.issue}`,
        );
      }
    }
  }

  return { occurrenceID, records: [set, ending] };
}

function buildCauses(sequences: readonly number[], identity: EventIdentity): readonly Reference[] {
  return sequences.map((sequence) => ({
    role: 'cause',
    target: { type: 'event', id: identity.eventIDOf(sequence) },
  }));
}

function toJsonObject(
  payload: ReminderSetPayload | ReminderDeliveredPayload | ReminderCancelledPayload,
): JsonObject {
  return { ...payload };
}
