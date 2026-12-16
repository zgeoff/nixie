import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE } from '@heynixie/reminders';
import type { Sql, SqlValue } from '@heynixie/storage';
import type { FeatureImporter, StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { buildReminderEvents } from './build-reminder-events';
import type { StagedReminderEvent, StagedTimer } from './collect-reminder-mismatches';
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

// A v1 value of a type its strict column can't hold breaks the source. Check reports it as a
// refusal, so the import stops before any write with a reason.
function readPlan(source: V1Source): ReminderPlan {
  let data: V1ReminderSource;

  try {
    data = readV1ReminderSource(source);
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }

    return {
      reminders: [],
      refusals: [
        {
          code: 'reminder-state-inconsistent',
          detail: `${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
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

function readMismatches(source: V1Source, target: StagedStore) {
  const plan = readPlan(source);

  const staged = target.transaction((sql, log) => ({
    events: new Map(
      plan.reminders.map((reminder) => [
        reminder.reminderID,
        readReminderEvents(sql, log, reminder.reminderID),
      ]),
    ),
    timers: sql
      .all('SELECT key, topic, due_at_ms, next_try_at_ms, state, payload FROM scheduling_timers')
      .map((row) => parseTimerRow(row)),
    stagedReminderIDs: readStagedReminderIDs(sql, log),
  }));

  return collectReminderMismatches(plan.reminders, staged);
}

const pageSize = 1000;

function readReminderEvents(
  sql: Sql,
  log: EventLog,
  reminderID: string,
): readonly StagedReminderEvent[] {
  return log
    .read(sql, { subject: { type: REMINDER_SUBJECT_TYPE, id: reminderID }, limit: pageSize })
    .map((event) => {
      const payload = log.readPayload(sql, event.eventID);

      return {
        kind: event.kind,
        origin: event.origin,
        payload: payload.kind === 'present' ? payload.payload : null,
      };
    });
}

function parseTimerRow(row: Readonly<Record<string, SqlValue>>): StagedTimer {
  const key = row['key'];
  const topic = row['topic'];
  const dueAtMs = row['due_at_ms'];
  const nextTryAtMs = row['next_try_at_ms'];
  const state = row['state'];
  const payload = row['payload'];

  if (
    typeof key !== 'string' ||
    typeof topic !== 'string' ||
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
    due_at_ms: dueAtMs,
    next_try_at_ms: nextTryAtMs,
    state,
    payload: typeof payload === 'string' ? payload : null,
  };
}

// Pages through the whole staged log, because the log reads by subject or by position only.
function readStagedReminderIDs(sql: Sql, log: EventLog): readonly string[] {
  const reminderIDs = new Set<string>();

  let afterSeq = 0;
  let page = log.read(sql, { afterSeq, limit: pageSize });

  while (page.length > 0) {
    for (const event of page) {
      if (event.subject.type === REMINDER_SUBJECT_TYPE) {
        reminderIDs.add(event.subject.id);
      }
    }

    afterSeq = page.at(-1)?.seq ?? afterSeq;
    page = page.length < pageSize ? [] : log.read(sql, { afterSeq, limit: pageSize });
  }

  return [...reminderIDs];
}
