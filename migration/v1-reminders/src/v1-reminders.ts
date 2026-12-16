import type { EventLog, Ref } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE } from '@heynixie/reminders';
import type { Sql, SqlValue } from '@heynixie/storage';
import type { FeatureImporter, StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { buildReminderEvents } from './build-reminder-events';
import type {
  StagedEvent,
  StagedItem,
  StagedSubject,
  StagedTimer,
} from './collect-reminder-mismatches';
import { collectReminderMismatches } from './collect-reminder-mismatches';
import { collectReminderPlan } from './collect-reminder-plan';
import { readV1ReminderSource } from './read-v1-reminder-source';
import type { ReminderPlan, V1ReminderSource } from './types';

// Imports v1 one-time reminders into the reminders and scheduling features. It reads only the
// stopped source and writes only events, so nothing in the runtime knows v1 existed.
export function v1Reminders(): FeatureImporter {
  return {
    name: 'reminders',
    tables: [
      'reminders',
      'reminder_versions',
      'reminder_moves',
      'trigger_definitions',
      'trigger_keys',
      'trigger_sources',
    ],
    check: (source) => Promise.resolve(readPlan(source).refusals),
    run: (source, target) => Promise.resolve(runReminderImport(source, target)),
    verify: (source, target) => Promise.resolve(readMismatches(source, target)),
  };
}

// A source missing a table or column the reminder importer reads, or holding a value its strict
// column can't hold, is damaged. Check reports it as a refusal, so the import stops before any write.
function readPlan(source: V1Source): ReminderPlan {
  let data: V1ReminderSource;

  try {
    data = readV1ReminderSource(source);
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return {
      reminders: [],
      refusals: [
        {
          code: 'source-damaged',
          detail: `the v1 reminder tables can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
      excluded: [],
    };
  }

  return collectReminderPlan(data);
}

function runReminderImport(source: V1Source, target: StagedStore) {
  const plan = readPlan(source);

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const records = plan.reminders.flatMap(
    (reminder) =>
      buildReminderEvents(reminder, {
        actors: target.actors,
        eventIDOf: (sequence) => target.eventIDOf(sequence),
        newID: () => crypto.randomUUID(),
      }).records,
  );

  const result = target.transaction((sql, log) => importEvents(sql, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported reminder event (${result.reason}): ${result.detail}`,
    );
  }

  const counts = {
    pending: 0,
    overdue: 0,
    delivered: 0,
    skipped: 0,
    cancelled: 0,
    shortIDsDropped: plan.reminders.length,
  };

  for (const reminder of plan.reminders) {
    counts[reminder.occurrence.kind] += 1;

    if (reminder.occurrence.kind === 'pending' && reminder.occurrence.isOverdue) {
      counts.overdue += 1;
    }
  }

  return { counts, excluded: plan.excluded };
}

// Reads only the structural columns, through the log's kind and subject indexes.
const stagedSubjectsQuery = `SELECT DISTINCT kind, subject_type, subject_id FROM events_log
  WHERE (kind >= 'reminders.' AND kind < 'reminders/')
    OR subject_type = 'reminder'
    OR (subject_type = 'timer' AND subject_id >= 'reminders/' AND subject_id < 'reminders0')`;

function readMismatches(source: V1Source, target: StagedStore) {
  const plan = readPlan(source);

  const staged = target.transaction((sql, log) => {
    const events = new Map(
      plan.reminders.map((reminder) => [
        reminder.reminderID,
        readSubjectEvents(sql, log, { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID }),
      ]),
    );

    const timerKeys = [...events.values()].flatMap((reminderEvents) => {
      const occurrenceID = reminderEvents[0]?.payload?.['occurrenceID'];

      return typeof occurrenceID === 'string' ? [`reminders/${occurrenceID}`] : [];
    });

    return {
      events,
      timerEvents: new Map(
        timerKeys.map((key) => [key, readSubjectEvents(sql, log, { type: 'timer', id: key })]),
      ),
      timers: sql
        .all(
          'SELECT key, topic, set_event_id, due_at_ms, next_try_at_ms, state FROM scheduling_timers',
        )
        .map((row) => parseTimerRow(row)),
      items: sql
        .all('SELECT reminder_id, occurrence_id, owner_id, due_at_ms, state FROM reminders_items')
        .map((row) => parseItemRow(row)),
      subjects: sql.all(stagedSubjectsQuery).map((row) => parseSubjectRow(row)),
    };
  });

  return collectReminderMismatches(plan.reminders, staged, {
    actors: target.actors,
    eventIDOf: (sequence) => target.eventIDOf(sequence),
  });
}

const pageSize = 1000;

// Reads one subject's events, with their payloads opened through the event log.
function readSubjectEvents(sql: Sql, log: EventLog, subject: Ref): readonly StagedEvent[] {
  return log.read(sql, { subject, limit: pageSize }).map((event) => {
    const payload = log.readPayload(sql, event.eventID);

    return {
      eventID: event.eventID,
      kind: event.kind,
      atMs: event.atMs,
      actorID: event.actorID,
      subject: event.subject,
      references: event.references,
      origin: event.origin,
      payload: payload.kind === 'present' ? payload.payload : null,
    };
  });
}

function parseTimerRow(row: Readonly<Record<string, SqlValue>>): StagedTimer {
  const key = row['key'];
  const topic = row['topic'];
  const setEventID = row['set_event_id'];
  const dueAtMs = row['due_at_ms'];
  const nextTryAtMs = row['next_try_at_ms'];
  const state = row['state'];

  if (
    typeof key !== 'string' ||
    typeof topic !== 'string' ||
    typeof setEventID !== 'string' ||
    typeof dueAtMs !== 'number' ||
    typeof nextTryAtMs !== 'number' ||
    typeof state !== 'string'
  ) {
    throw new TypeError(
      `scheduling_timers holds a row of an unexpected shape: ${JSON.stringify(key)}`,
    );
  }

  return {
    key,
    topic,
    set_event_id: setEventID,
    due_at_ms: dueAtMs,
    next_try_at_ms: nextTryAtMs,
    state,
  };
}

function parseItemRow(row: Readonly<Record<string, SqlValue>>): StagedItem {
  const reminderID = row['reminder_id'];
  const occurrenceID = row['occurrence_id'];
  const ownerID = row['owner_id'];
  const dueAtMs = row['due_at_ms'];
  const state = row['state'];

  if (
    typeof reminderID !== 'string' ||
    typeof occurrenceID !== 'string' ||
    typeof ownerID !== 'string' ||
    typeof dueAtMs !== 'number' ||
    typeof state !== 'string'
  ) {
    throw new TypeError(
      `reminders_items holds a row of an unexpected shape: ${JSON.stringify(reminderID)}`,
    );
  }

  return {
    reminder_id: reminderID,
    occurrence_id: occurrenceID,
    owner_id: ownerID,
    due_at_ms: dueAtMs,
    state,
  };
}

function parseSubjectRow(row: Readonly<Record<string, SqlValue>>): StagedSubject {
  const kind = row['kind'];
  const type = row['subject_type'];
  const id = row['subject_id'];

  if (typeof kind !== 'string' || typeof type !== 'string' || typeof id !== 'string') {
    throw new TypeError(`events_log holds a row of an unexpected shape: ${JSON.stringify(kind)}`);
  }

  return { kind, subject: { type, id } };
}
