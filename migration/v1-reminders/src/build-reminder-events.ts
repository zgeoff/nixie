import type { Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import {
  REMINDER_SUBJECT_TYPE,
  REMINDER_TIMER_TOPIC,
  parseReminderEvent,
  toStoredContent,
} from '@heynixie/reminders';
import type { ReminderEventKind } from '@heynixie/reminders';
import { buildTimerReferences, buildTimerSetDraft } from '@heynixie/timers';
import invariant from 'tiny-invariant';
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

// A pending reminder gets reminders.set and its timer at the original due time; a spent one gets its
// ending and no timer. A repeating one gets the last times it came, and the conversion sets its timer.
// The set copies the reminder's v1 records and names its v1 setter as actor. A cancel is the system's.
export function buildReminderEvents(
  reminder: ImportedReminder,
  identity: EventIdentity,
): readonly ImportRecord[] {
  const subject = { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID };

  const setActorID =
    reminder.setBy === 'assistant' ? identity.actors.assistantID : identity.actors.systemID;

  const setCauses = [
    reminder.setSequence,
    ...(reminder.updateSequence === null ? [] : [reminder.updateSequence]),
  ];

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
    content: { kind: 'present', payload: toStoredContent(reminder.content) },
  };

  const buildEnding = (kind: ReminderEventKind, atMs: number, sequence: number): ImportRecord => ({
    eventID: identity.newID(),
    atMs,
    actorID: identity.actors.systemID,
    kind,
    subject,
    references: buildCauses([sequence], identity),
    content: { kind: 'present', payload: {} },
  });

  const rest = match(reminder.occurrence)
    .returnType<readonly ImportRecord[]>()
    .with({ kind: 'pending' }, () => {
      const when = reminder.content.when;

      invariant('at' in when, 'a pending reminder comes once');

      // The stored key starts with the feature's name, as the timers service writes it.
      const draft = buildTimerSetDraft({
        key: `${REMINDER_TIMER_TOPIC}/${reminder.reminderID}`,
        topic: REMINDER_TIMER_TOPIC,
        dueAtMs: when.at,
        payload: {},
        copies: [subject],
      });

      return [
        {
          eventID: identity.newID(),
          atMs: reminder.setAtMs,
          actorID: setActorID,
          kind: draft.kind,
          subject: draft.subject,
          references: [...buildTimerReferences(draft.copies), ...buildCauses(setCauses, identity)],
          content: { kind: 'present', payload: draft.payload },
        },
      ];
    })
    .with({ kind: 'repeating' }, (occurrence) =>
      occurrence.fires.map((fire) => buildEnding('reminders.delivered', fire.atMs, fire.sequence)),
    )
    .with({ kind: 'delivered' }, (occurrence) => [
      buildEnding('reminders.delivered', occurrence.deliveredAtMs, occurrence.firedSequence),
    ])
    .with({ kind: 'skipped' }, (occurrence) => [
      buildEnding('reminders.cancelled', occurrence.skippedAtMs, occurrence.skippedSequence),
    ])
    .with({ kind: 'cancelled' }, (occurrence) => [
      buildEnding('reminders.cancelled', occurrence.cancelledAtMs, occurrence.cancelSequence),
    ])
    .exhaustive();

  const records = [set, ...rest];

  for (const record of records) {
    if (record.kind.startsWith('reminders.') && record.content.kind === 'present') {
      parseReminderEvent(record.kind, record.content.payload);
    }
  }

  return records;
}

function buildCauses(sequences: readonly number[], identity: EventIdentity): readonly Reference[] {
  return sequences.map((sequence) => ({
    role: 'cause',
    target: { type: 'event', id: identity.eventIDOf(sequence) },
  }));
}
