import type { JsonObject, NextWake, ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { LATE_MS } from '../constants.ts';
import { readRepeatOfTimer } from '../repeats/read-repeat.ts';
import type { RepeatRow } from '../repeats/read-repeat.ts';
import { runRepeatDue } from '../repeats/run-repeat-due.ts';
import type { RepeatOutcome } from '../repeats/run-repeat-due.ts';
import type { ReadZone } from '../repeats/write-repeat-armed.ts';
import { parseSubjects } from '../timers/parse-subjects.ts';
import { parseTimerSetPayload } from '../timers/parse-timer-set-payload.ts';
import { readTimer } from '../timers/read-timer.ts';
import type {
  Due,
  DueHandler,
  HandlerOutcome,
  PassedTime,
  TimerRow,
  TimersScope,
} from '../types.ts';
import { pickTimerCompletion } from './pick-timer-completion.ts';
import { probeWaitsForResume } from './probe-waits-for-resume.ts';

const batchSize = 100;

export interface DeliveryPorts {
  readonly handlers: Readonly<Record<string, DueHandler>>;
  readonly readZone: ReadZone;
}

// One round of work, with a transaction per timer, so one recipient's failure never touches
// another's delivery. A delivery that fails to commit is recorded as failed in a second
// transaction, so it backs off like any other, and the work throws after trying the rest.
export async function runDueTimers(
  context: WorkerContext<TimersScope>,
  ports: DeliveryPorts,
): Promise<NextWake> {
  const topics = Object.keys(ports.handlers);

  if (topics.length === 0) {
    return { nextAtMs: null };
  }

  const dueTimers = await context.read((tx) => readDueTimers(tx, topics));

  const errors: unknown[] = [];

  for (const timer of dueTimers) {
    if (context.closing.aborted) {
      break;
    }

    try {
      await context.write((tx) => writeDelivery(tx, timer, ports));
    } catch (error) {
      errors.push(error);

      await writeUncommitted(context, timer, error, errors);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, `${errors.length} timer deliveries failed to commit`);
  }

  const nextAtMs = await context.read((tx) =>
    dueTimers.length === batchSize ? Promise.resolve(tx.nowMs) : readNextTryAtMs(tx, topics),
  );

  return { nextAtMs };
}

type ScheduledTimer = Pick<TimerRow, 'key' | 'setEventID'>;

// The timers to deliver now, in the order they were due. While all of nixie is held, those are the
// ones that serve a subject the user let through.
async function readDueTimers(
  tx: ReadTx<TimersScope>,
  topics: readonly string[],
): Promise<readonly ScheduledTimer[]> {
  const due = tx.db
    .selectFrom('timers_timers')
    .select(['key', 'subjects', 'set_event_id as setEventID'])
    .where('state', '=', 'pending')
    .where('next_try_at_ms', '<=', tx.nowMs)
    .where('topic', 'in', topics)
    .orderBy('due_at_ms')
    .orderBy('key');

  const isAllHeld = await probeWaitsForResume(tx, []);

  if (!isAllHeld) {
    const rows = await due.limit(batchSize).execute();

    return rows;
  }

  const rows = await due.where('subjects', '!=', '[]').execute();

  const held = new Map<string, boolean>();

  const timers: ScheduledTimer[] = [];

  for (const row of rows) {
    if (!held.has(row.subjects)) {
      const isHeld = await probeWaitsForResume(tx, parseSubjects(row.subjects));

      held.set(row.subjects, isHeld);
    }

    if (held.get(row.subjects) === false && timers.length < batchSize) {
      timers.push(row);
    }
  }

  return timers;
}

async function writeDelivery(
  tx: WriteTx<TimersScope>,
  scheduled: ScheduledTimer,
  ports: DeliveryPorts,
): Promise<void> {
  const key = scheduled.key;

  const delivered = await readTimer(tx.db, key);

  if (
    delivered?.state !== 'pending' ||
    delivered.setEventID !== scheduled.setEventID ||
    delivered.nextTryAtMs > tx.nowMs
  ) {
    return;
  }

  const handler = ports.handlers[delivered.topic];

  // The user may have paused nixie since the worker looked.
  const isHeld = await probeWaitsForResume(tx, delivered.subjects);

  if (handler === undefined || isHeld) {
    return;
  }

  const repeat = await readRepeatOfTimer(tx.db, key);

  const delivery =
    repeat === undefined
      ? await runSingle(tx, handler, delivered)
      : await runRepeat(tx, ports, { repeat, handler, timer: delivered });

  const after = await readTimer(tx.db, key);

  // A feature that set the same schedule for another subject as it ran gave this time a new event.
  const isCarried = delivery.isStillArmed && after !== undefined;

  const completion = pickTimerCompletion({
    delivered: isCarried
      ? { ...delivered, setEventID: after.setEventID, subjects: after.subjects }
      : delivered,
    after,
    outcome: delivery.outcome,
    passed: pickPassed(repeat?.key ?? key, delivered.topic, delivery.time, tx.nowMs),
    nowMs: tx.nowMs,
  });

  if (completion !== null) {
    await tx.append(completion);
  }
}

async function runSingle(
  tx: WriteTx<TimersScope>,
  handler: DueHandler,
  timer: TimerRow,
): Promise<RepeatOutcome> {
  const outcome = await runHandler(tx, handler, {
    key: timer.key,
    topic: timer.topic,
    dueAtMs: timer.dueAtMs,
    attempt: timer.attempts + 1,
    payload: await readTimerPayload(tx, timer),
    subjects: timer.subjects,
    missed: 0,
  });

  return {
    outcome,
    isStillArmed: false,
    time: { dueAtMs: timer.dueAtMs, missed: 0, reason: null },
  };
}

// The handler is a port: a throw has already rolled back its writes.
async function runHandler(
  tx: WriteTx<TimersScope>,
  handler: DueHandler,
  due: Due,
): Promise<HandlerOutcome> {
  try {
    await handler(tx.wired, due);

    return { kind: 'done' };
  } catch (error) {
    return { kind: 'threw', error: String(error) };
  }
}

// The table holds no payload, so the IDs stay sealed in the set event until delivery opens them.
async function readTimerPayload(tx: WriteTx<TimersScope>, timer: TimerRow): Promise<JsonObject> {
  const opened = await tx.readPayload(timer.setEventID);

  return match(opened)
    .with({ kind: 'present' }, (present) => parseTimerSetPayload(present.payload).payload)
    .with({ kind: 'erased' }, () => {
      throw new Error(`the set event of timer ${timer.key} is erased, but its row remains`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`the set event of timer ${timer.key} could not be opened: ${damaged.detail}`);
    })
    .exhaustive();
}

interface DueRepeat {
  readonly repeat: RepeatRow;
  readonly handler: DueHandler;
  readonly timer: TimerRow;
}

// The repeat arms its next time only when this one is over, so a try that failed is tried again.
function runRepeat(
  tx: WriteTx<TimersScope>,
  ports: DeliveryPorts,
  dueRepeat: DueRepeat,
): Promise<RepeatOutcome> {
  const timer = dueRepeat.timer;

  return runRepeatDue(tx, ports.readZone, {
    repeat: dueRepeat.repeat,
    dueAtMs: timer.dueAtMs,
    run: (fired) =>
      runHandler(tx, dueRepeat.handler, {
        topic: timer.topic,
        attempt: timer.attempts + 1,
        subjects: timer.subjects,
        ...fired,
      }),
  });
}

// What to keep of a time that passed, or that came late, or null for one on time.
function pickPassed(
  key: string,
  topic: string,
  time: RepeatOutcome['time'],
  nowMs: number,
): PassedTime | null {
  if (time === null || (time.reason === null && nowMs - time.dueAtMs <= LATE_MS)) {
    return null;
  }

  return {
    topic,
    key,
    dueAtMs: time.dueAtMs,
    cameAtMs: time.reason === null ? nowMs : null,
    missed: time.missed,
    reason: time.reason,
  };
}

async function writeUncommitted(
  context: WorkerContext<TimersScope>,
  scheduled: ScheduledTimer,
  error: unknown,
  errors: unknown[],
): Promise<void> {
  try {
    await context.write(async (tx) => {
      const timer = await readTimer(tx.db, scheduled.key);

      if (timer?.setEventID !== scheduled.setEventID) {
        return;
      }

      const completion = pickTimerCompletion({
        delivered: timer,
        after: timer,
        outcome: { kind: 'threw', error: String(error) },
        passed: null,
        nowMs: tx.nowMs,
      });

      if (completion !== null) {
        await tx.append(completion);
      }
    });
  } catch (recordError) {
    errors.push(recordError);
  }
}

// When the next timer comes due, or null. While all of nixie is held a due timer waits for the user,
// whose resume wakes the worker.
async function readNextTryAtMs(
  tx: ReadTx<TimersScope>,
  topics: readonly string[],
): Promise<number | null> {
  const isAllHeld = await probeWaitsForResume(tx, []);

  const next = await tx.db
    .selectFrom('timers_timers')
    .select((eb) => eb.fn.min('next_try_at_ms').as('atMs'))
    .where('state', '=', 'pending')
    .where('topic', 'in', topics)
    .$if(isAllHeld, (query) => query.where('next_try_at_ms', '>', tx.nowMs))
    .executeTakeFirst();

  return next?.atMs ?? null;
}
