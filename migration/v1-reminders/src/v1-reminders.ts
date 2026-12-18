import type { EventLog, SubjectRef } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE, REMINDER_TIMER_TOPIC } from '@heynixie/reminders';
import type { ReadTransaction } from '@heynixie/storage';
import { timerSubjectType } from '@heynixie/timers';
import type { FeatureImporter, StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { claimedTables, collectReminderAccounts } from './accounts/collect-reminder-accounts.ts';
import { buildHistoryCopies } from './build-history-copies.ts';
import { buildReminderEvents } from './build-reminder-events.ts';
import type { StagedEvent, StagedSubject } from './collect-reminder-mismatches.ts';
import { collectReminderMismatches } from './collect-reminder-mismatches.ts';
import { collectReminderPlan } from './collect-reminder-plan.ts';
import { readV1ReminderSource } from './read-v1-reminder-source.ts';
import type { ReminderPlan, V1ReminderSource } from './types.ts';

// Imports v1 one-time reminders into the reminders feature and the timers service. It reads only the
// stopped source and writes only events, so nothing in the runtime knows v1 existed.
export function v1Reminders(): FeatureImporter {
  return {
    name: 'reminders',
    tables: [...claimedTables],
    check: (source) => Promise.resolve(readPlan(source).refusals),
    historyReferences: (source) => Promise.resolve(buildHistoryCopies(readPlan(source).reminders)),
    run: (source, target) => writeReminderImport(source, target),
    verify: (source, target) => readMismatches(source, target),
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

async function writeReminderImport(source: V1Source, target: StagedStore) {
  const data = readV1ReminderSource(source);
  const plan = collectReminderPlan(data);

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

  const result = await target.write((tx, log) => importEvents(tx, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported reminder event (${result.reason}): ${result.detail}`,
    );
  }

  const counts = { pending: 0, overdue: 0, delivered: 0, skipped: 0, cancelled: 0 };

  for (const reminder of plan.reminders) {
    counts[reminder.occurrence.kind] += 1;

    if (reminder.occurrence.kind === 'pending' && reminder.occurrence.isOverdue) {
      counts.overdue += 1;
    }
  }

  return { counts, excluded: plan.excluded, accounted: collectReminderAccounts(data, plan) };
}

async function readMismatches(source: V1Source, target: StagedStore) {
  const plan = readPlan(source);

  const staged = await target.read(async (tx, log) => {
    const events = new Map<string, readonly StagedEvent[]>();

    for (const reminder of plan.reminders) {
      const subject = { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID };

      const subjectEvents = await readSubjectEvents(tx, log, subject);

      events.set(reminder.reminderID, subjectEvents);
    }

    const timerEvents = new Map<string, readonly StagedEvent[]>();

    for (const reminderEvents of events.values()) {
      const occurrenceID = reminderEvents[0]?.payload?.['occurrenceID'];

      if (typeof occurrenceID === 'string') {
        const key = `${REMINDER_TIMER_TOPIC}/${occurrenceID}`;

        const keyEvents = await readSubjectEvents(tx, log, { type: timerSubjectType, id: key });

        timerEvents.set(key, keyEvents);
      }
    }

    const subjects = await readReminderSubjects(tx, log);

    return { events, timerEvents, subjects };
  });

  return collectReminderMismatches(plan.reminders, staged, {
    actors: target.actors,
    eventIDOf: (sequence) => target.eventIDOf(sequence),
  });
}

const pageSize = 1000;

// Reads one subject's events, with their payloads opened through the event log.
async function readSubjectEvents(
  tx: ReadTransaction,
  log: EventLog,
  subject: SubjectRef,
): Promise<readonly StagedEvent[]> {
  const envelopes = await log.read(tx, { subject, limit: pageSize });

  const events: StagedEvent[] = [];

  for (const event of envelopes) {
    const payload = await log.readPayload(tx, event.eventID);

    events.push({
      eventID: event.eventID,
      kind: event.kind,
      atMs: event.atMs,
      actorID: event.actorID,
      subject: event.subject,
      shortID: event.shortID,
      references: event.references,
      origin: event.origin,
      payload: payload.kind === 'present' ? payload.payload : null,
    });
  }

  return events;
}

// Every event of a reminders kind, or about a reminder or a reminder's timer, a page at a time.
async function readReminderSubjects(
  tx: ReadTransaction,
  log: EventLog,
): Promise<readonly StagedSubject[]> {
  const subjects: StagedSubject[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: pageSize });

    for (const event of page) {
      if (
        event.kind.startsWith('reminders.') ||
        event.subject.type === REMINDER_SUBJECT_TYPE ||
        (event.subject.type === timerSubjectType &&
          event.subject.id.startsWith(`${REMINDER_TIMER_TOPIC}/`))
      ) {
        subjects.push({ kind: event.kind, subject: event.subject });
      }
    }

    const last = page.at(-1);

    if (last === undefined) {
      return subjects;
    }

    afterSeq = last.seq;
  }
}
