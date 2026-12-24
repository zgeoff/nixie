import type { EventLog, SubjectRef } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { REMINDER_SUBJECT_TYPE, REMINDER_TIMER_TOPIC } from '@heynixie/reminders';
import type { ReadTransaction } from '@heynixie/storage';
import { timerSubjectType } from '@heynixie/timers';
import type {
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { claimedTables, collectReminderAccounts } from './accounts/collect-reminder-accounts.ts';
import { buildHistoryCopies } from './build-history-copies.ts';
import { buildReminderEvents } from './build-reminder-events.ts';
import type { StagedSubject } from './collect-reminder-mismatches.ts';
import { collectReminderMismatches } from './collect-reminder-mismatches.ts';
import { REPEAT_SUBJECT_TYPE } from './constants.ts';
import { collectReminderPlan } from './plan/collect-reminder-plan.ts';
import { readV1ReminderSource } from './read-v1-reminder-source.ts';
import { writeRepeating } from './repeats/write-repeating.ts';
import type { ReminderPlan, StagedEvent, V1ReminderSource } from './types.ts';

export interface V1RemindersOptions {
  // The zone v1 read a schedule of the owner's in, or null when v1 had none.
  readonly ownerZone: string | null;

  // Now, which a snoozed time must be later than.
  readonly readNowMs: () => number;

  // Called with the time that the repeating reminder set next counts from, just before the act, and
  // with null just after. The conversion build reads it.
  readonly carryAfterMs: (afterMs: number | null) => void;
}

// Imports v1's reminders into the reminders feature and the timers service. It writes each one as
// events, and sets the timer of one that repeats through the feature's own operations, so nothing in
// the runtime knows v1 existed.
export function v1Reminders(options: V1RemindersOptions): FeatureImporter {
  // One import reads the time once, so a snooze that ends while it runs can't change its plan.
  let nowMs: number | null = null;

  const readNowMs = () => {
    nowMs ??= options.readNowMs();

    return nowMs;
  };

  const steady = { ...options, readNowMs };
  const readPlan = (source: V1Source) => readReminderPlan(source, steady);

  return {
    name: 'reminders',
    tables: [...claimedTables],
    check: (source) => Promise.resolve(readPlan(source).refusals),
    historyReferences: (source) => Promise.resolve(buildHistoryCopies(readPlan(source).reminders)),
    run: (source, target) => writeReminderImport(source, target, steady),
    convert: (source, session) => convertRepeating(readPlan(source), session, steady),
    verify: (source, target) => readMismatches(readPlan(source), target),
  };
}

// A source missing a table or column the reminder importer reads, or holding a value its strict
// column can't hold, is damaged. Check reports it as a refusal, so the import stops before any write.
function readReminderPlan(source: V1Source, options: V1RemindersOptions): ReminderPlan {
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

  return collectReminderPlan(data, { ownerZone: options.ownerZone, nowMs: options.readNowMs() });
}

async function writeReminderImport(
  source: V1Source,
  target: StagedStore,
  options: V1RemindersOptions,
) {
  const data = readV1ReminderSource(source);

  const plan = collectReminderPlan(data, {
    ownerZone: options.ownerZone,
    nowMs: options.readNowMs(),
  });

  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const records = plan.reminders.flatMap((reminder) =>
    buildReminderEvents(reminder, {
      actors: target.actors,
      eventIDOf: (sequence) => target.eventIDOf(sequence),
      newID: () => crypto.randomUUID(),
    }),
  );

  const result = await target.write((tx, log) => importEvents(tx, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported reminder event (${result.reason}): ${result.detail}`,
    );
  }

  const counts = { pending: 0, overdue: 0, repeating: 0, delivered: 0, skipped: 0, cancelled: 0 };

  for (const reminder of plan.reminders) {
    counts[reminder.occurrence.kind] += 1;

    if (reminder.occurrence.kind === 'pending' && reminder.occurrence.isOverdue) {
      counts.overdue += 1;
    }
  }

  return { counts, excluded: plan.excluded, accounted: collectReminderAccounts(data, plan) };
}

async function convertRepeating(
  plan: ReminderPlan,
  session: ConversionSession,
  options: V1RemindersOptions,
): Promise<ConversionReport> {
  const applied: { what: string; detail: string }[] = [];
  const refusals: { code: string; detail: string }[] = [];

  for (const reminder of plan.reminders) {
    if (reminder.occurrence.kind === 'repeating') {
      const what = `v1 reminder ${reminder.shortID}`;

      const written = await writeRepeating(session, options.carryAfterMs, {
        ...reminder,
        occurrence: reminder.occurrence,
      });

      if (written.kind === 'refused') {
        refusals.push({
          code: 'reminder-not-set',
          detail: `${what} can't go on in v2: ${written.detail}. Change it or cancel it in v1, then stop v1, take a new fingerprint and import again.`,
        });
      } else {
        const from = new Date(reminder.occurrence.afterMs).toISOString();

        applied.push({ what, detail: `goes on from ${from}, the last time v1 handled` });
      }
    }
  }

  return { applied, pending: [], unrepresentable: [], refusals };
}

async function readMismatches(plan: ReminderPlan, target: StagedStore) {
  const staged = await target.read(async (tx, log) => {
    const events = new Map<string, readonly StagedEvent[]>();

    for (const reminder of plan.reminders) {
      const subject = { type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID };

      const subjectEvents = await readSubjectEvents(tx, log, subject);

      events.set(reminder.reminderID, subjectEvents);
    }

    const timerEvents = new Map<string, readonly StagedEvent[]>();
    const repeatEvents = new Map<string, readonly StagedEvent[]>();

    for (const reminder of plan.reminders) {
      const key = `${REMINDER_TIMER_TOPIC}/${reminder.reminderID}`;

      const keyEvents = await readSubjectEvents(tx, log, { type: timerSubjectType, id: key });
      const repeats = await readSubjectEvents(tx, log, { type: REPEAT_SUBJECT_TYPE, id: key });

      timerEvents.set(key, keyEvents);
      repeatEvents.set(key, repeats);
    }

    const subjects = await readReminderSubjects(tx, log);

    return { events, timerEvents, repeatEvents, subjects };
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
        ((event.subject.type === timerSubjectType || event.subject.type === REPEAT_SUBJECT_TYPE) &&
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
