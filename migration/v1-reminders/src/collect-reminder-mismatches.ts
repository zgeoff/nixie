import { UnreadableEventError } from '@heynixie/events';
import type { JsonObject, Reference, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE, REMINDER_TIMER_TOPIC } from '@heynixie/reminders';
import { parseTimerEvent, timerSubjectType } from '@heynixie/timers';
import type { Mismatch } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import type { EventIdentity } from './build-reminder-events.ts';
import { buildReminderEvents } from './build-reminder-events.ts';
import { toCanonicalJSON } from './parse-reminder-records.ts';
import type { ImportedReminder } from './types.ts';

export interface StagedEvent {
  readonly eventID: string;
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly Reference[];
  readonly origin: string;
  readonly payload: JsonObject | null;
}

export interface StagedSubject {
  readonly kind: string;
  readonly subject: SubjectRef;
}

export interface StagedReminders {
  // the events whose subject is each v1 reminder, in seq order
  readonly events: ReadonlyMap<string, readonly StagedEvent[]>;

  // the events whose subject is each reminder timer, by timer key, in seq order
  readonly timerEvents: ReadonlyMap<string, readonly StagedEvent[]>;

  // each kind and subject of an event that is a reminders kind, or about a reminder or its timer
  readonly subjects: readonly StagedSubject[];
}

// Each staged event must match, field for field, the one the importer builds from v1. A spent
// occurrence has no timer event, so it can't deliver again. Only events are compared, because a
// staged store may hold no feature tables until its first start.
export function collectReminderMismatches(
  reminders: readonly ImportedReminder[],
  staged: StagedReminders,
  identity: Omit<EventIdentity, 'newID'>,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];

  const expectedIDs = new Set(reminders.map((reminder) => reminder.reminderID));
  const timerKeys = new Set<string>();

  for (const reminder of reminders) {
    const label = `reminder ${reminder.reminderID}`;
    const events = staged.events.get(reminder.reminderID) ?? [];
    const occurrenceID = events[0]?.payload?.['occurrenceID'];

    if (typeof occurrenceID !== 'string' || occurrenceID === '') {
      mismatches.push({ what: label, detail: 'has no reminders.set that names an occurrence' });
      continue;
    }

    const expected = buildReminderEvents(reminder, { ...identity, newID: () => occurrenceID });
    const timerKey = `${REMINDER_TIMER_TOPIC}/${occurrenceID}`;

    timerKeys.add(timerKey);

    const differences = [
      ...collectEventDifferences(
        'reminder events',
        reminder.shortID,
        events,
        expected.records.filter((record) => record.subject.type === REMINDER_SUBJECT_TYPE),
      ),
      ...collectEventDifferences(
        'timer events',
        null,
        staged.timerEvents.get(timerKey) ?? [],
        expected.records.filter((record) => record.subject.type !== REMINDER_SUBJECT_TYPE),
      ),
      ...collectUnreadableTimerEvents(staged.timerEvents.get(timerKey) ?? [], expected.records),
    ];

    for (const detail of differences) {
      mismatches.push({ what: label, detail });
    }
  }

  for (const entry of staged.subjects) {
    if (!isOwnedSubject(entry, expectedIDs, timerKeys)) {
      mismatches.push({
        what: `event ${entry.kind}`,
        detail: `is about ${entry.subject.type} ${entry.subject.id}, which belongs to no imported reminder`,
      });
    }
  }

  return mismatches;
}

const comparedFields = [
  'kind',
  'atMs',
  'actorID',
  'subject',
  'shortID',
  'references',
  'origin',
  'payload',
] as const;

// Every event of a subject carries the subject's short ID.
function collectEventDifferences(
  what: string,
  shortID: string | null,
  events: readonly StagedEvent[],
  expected: readonly ImportRecord[],
): readonly string[] {
  if (events.length !== expected.length) {
    return [
      `has ${events.length} ${what} [${events.map((event) => event.kind).join(', ')}], expected ${expected.length} [${expected.map((record) => record.kind).join(', ')}]`,
    ];
  }

  return events.flatMap((event, index) => {
    const record = expected[index];

    if (record === undefined) {
      return [];
    }

    const wanted = {
      kind: record.kind,
      atMs: record.atMs,
      actorID: record.actorID,
      subject: record.subject,
      shortID,
      references: record.references ?? [],
      origin: 'imported',
      payload: record.content.kind === 'present' ? record.content.payload : null,
    };

    const fields = comparedFields.filter(
      (field) => toCanonicalJSON(event[field]) !== toCanonicalJSON(wanted[field]),
    );

    return fields.length === 0
      ? []
      : [`its ${record.kind} differs from v1 in ${fields.join(', ')}`];
  });
}

// The timers feature opens each of these events once the store starts, so it must read them. An event
// of a kind that the import never writes is reported beside it, and may have no reader.
function collectUnreadableTimerEvents(
  events: readonly StagedEvent[],
  expected: readonly ImportRecord[],
): readonly string[] {
  const timerRecords = expected.filter((record) => record.subject.type === timerSubjectType);

  const kinds = new Set(timerRecords.map((record) => record.kind));

  return events.flatMap((event) => {
    if (event.payload === null || !kinds.has(event.kind)) {
      return [];
    }

    try {
      parseTimerEvent(event.kind, event.payload);

      return [];
    } catch (error) {
      if (error instanceof UnreadableEventError) {
        return [`the timers feature can't read it: ${error.message}`];
      }

      throw error;
    }
  });
}

function isOwnedSubject(
  staged: StagedSubject,
  reminderIDs: ReadonlySet<string>,
  timerKeys: ReadonlySet<string>,
): boolean {
  return match(staged.subject.type)
    .with(REMINDER_SUBJECT_TYPE, () => reminderIDs.has(staged.subject.id))
    .with(timerSubjectType, () => timerKeys.has(staged.subject.id))
    .otherwise(() => false);
}
