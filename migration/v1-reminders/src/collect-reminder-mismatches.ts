import type { JsonObject, Ref, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE } from '@heynixie/reminders';
import type { Mismatch } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import type { EventIdentity } from './build-reminder-events';
import { buildReminderEvents } from './build-reminder-events';
import { toCanonicalJSON } from './parse-reminder-records';
import type { ImportedReminder } from './types';

export interface StagedEvent {
  readonly eventID: string;
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: Ref;
  readonly references: readonly Reference[];
  readonly origin: string;
  readonly payload: JsonObject | null;
}

// The structural columns of a scheduling timer; its payload lives only in its sealed event.
export interface StagedTimer {
  readonly key: string;
  readonly topic: string;
  readonly set_event_id: string;
  readonly due_at_ms: number;
  readonly next_try_at_ms: number;
  readonly state: string;
}

// The structural columns of the reminders projection; its text lives only in sealed events.
export interface StagedItem {
  readonly reminder_id: string;
  readonly occurrence_id: string;
  readonly owner_id: string;
  readonly due_at_ms: number;
  readonly state: string;
}

export interface StagedSubject {
  readonly kind: string;
  readonly subject: Ref;
}

export interface StagedReminders {
  // the events whose subject is each v1 reminder, in seq order
  readonly events: ReadonlyMap<string, readonly StagedEvent[]>;

  // the events whose subject is each reminder timer, by timer key, in seq order
  readonly timerEvents: ReadonlyMap<string, readonly StagedEvent[]>;
  readonly timers: readonly StagedTimer[];
  readonly items: readonly StagedItem[];

  // each kind and subject of an event that is a reminders kind, or about a reminder or its timer
  readonly subjects: readonly StagedSubject[];
}

// Each staged event must match, field for field, the one the importer builds from v1, and so must
// the timer and projection rows they fold into. A pending occurrence has one pending timer at its
// original due time; a spent one has its ending and no timer, so it cannot deliver again.
export function collectReminderMismatches(
  reminders: readonly ImportedReminder[],
  staged: StagedReminders,
  identity: Omit<EventIdentity, 'newID'>,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];
  const reminderTimers = staged.timers.filter((timer) => timer.topic === 'reminders');

  const items = new Map(staged.items.map((item) => [item.reminder_id, item]));
  const expectedIDs = new Set(reminders.map((reminder) => reminder.reminderID));

  const pendingCount = reminders.filter(
    (reminder) => reminder.occurrence.kind === 'pending',
  ).length;

  for (const item of staged.items) {
    if (!expectedIDs.has(item.reminder_id)) {
      mismatches.push({
        what: `reminder ${item.reminder_id}`,
        detail: 'is staged, and v1 has no such reminder to import',
      });
    }
  }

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
    const timerKey = `reminders/${occurrenceID}`;

    timerKeys.add(timerKey);

    const differences = [
      ...collectEventDifferences(
        'reminder events',
        events,
        expected.records.filter((record) => record.subject.type === REMINDER_SUBJECT_TYPE),
      ),
      ...collectEventDifferences(
        'timer events',
        staged.timerEvents.get(timerKey) ?? [],
        expected.records.filter((record) => record.subject.type !== REMINDER_SUBJECT_TYPE),
      ),
      ...collectTimerDifferences(
        reminder,
        reminderTimers.filter((timer) => timer.key === timerKey),
        staged.timerEvents.get(timerKey)?.[0]?.eventID,
      ),
      ...collectItemDifferences(
        reminder,
        occurrenceID,
        identity.actors.ownerID,
        items.get(reminder.reminderID),
      ),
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

  if (reminderTimers.length !== pendingCount) {
    mismatches.push({
      what: 'scheduling_timers',
      detail: `holds ${reminderTimers.length} reminder timers for ${pendingCount} pending reminders`,
    });
  }

  return mismatches;
}

const comparedFields = [
  'kind',
  'atMs',
  'actorID',
  'subject',
  'references',
  'origin',
  'payload',
] as const;

function collectEventDifferences(
  what: string,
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

// A pending occurrence's timer row is the one its own scheduling.set event folded into.
function collectTimerDifferences(
  reminder: ImportedReminder,
  timers: readonly StagedTimer[],
  setEventID: string | undefined,
): readonly string[] {
  if (reminder.occurrence.kind !== 'pending') {
    return timers.length === 0
      ? []
      : [`is ${reminder.occurrence.kind} in v1 and must have no timer; found ${timers.length}`];
  }

  const [timer] = timers;

  const isArmed =
    timers.length === 1 &&
    timer !== undefined &&
    timer.set_event_id === setEventID &&
    timer.state === 'pending' &&
    timer.due_at_ms === reminder.dueAtMs &&
    timer.next_try_at_ms === reminder.dueAtMs;

  return isArmed
    ? []
    : [
        `is pending in v1 and needs one pending timer for its occurrence at ${new Date(reminder.dueAtMs).toISOString()}; found ${timers.length}`,
      ];
}

function collectItemDifferences(
  reminder: ImportedReminder,
  occurrenceID: string,
  ownerID: string,
  item: StagedItem | undefined,
): readonly string[] {
  if (item === undefined) {
    return ['has no row in the reminders projection'];
  }

  const state = match(reminder.occurrence.kind)
    .with('pending', () => 'scheduled')
    .with('delivered', () => 'delivered')
    .with('skipped', 'cancelled', () => 'cancelled')
    .exhaustive();

  const fields = [
    ...(item.occurrence_id === occurrenceID ? [] : ['occurrence']),
    ...(item.owner_id === ownerID ? [] : ['owner']),
    ...(item.due_at_ms === reminder.dueAtMs ? [] : ['due time']),
    ...(item.state === state ? [] : ['state']),
  ];

  return fields.length === 0
    ? []
    : [`its reminders projection row differs from v1 in ${fields.join(', ')}`];
}

function isOwnedSubject(
  staged: StagedSubject,
  reminderIDs: ReadonlySet<string>,
  timerKeys: ReadonlySet<string>,
): boolean {
  return match(staged.subject.type)
    .with(REMINDER_SUBJECT_TYPE, () => reminderIDs.has(staged.subject.id))
    .with('timer', () => timerKeys.has(staged.subject.id))
    .otherwise(() => false);
}
