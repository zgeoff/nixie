import type { JsonObject, NextWake, ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { readRepeatOfTimer } from '../repeats/read-repeat.ts';
import type { RepeatRow } from '../repeats/read-repeat.ts';
import { runRepeatDue } from '../repeats/run-repeat-due.ts';
import type { ReadZone } from '../repeats/write-repeat-armed.ts';
import { readTimer } from '../timers/read-timer.ts';
import type {
  DeliverDue,
  Due,
  DueHandler,
  HandlerOutcome,
  TimerRow,
  TimersScope,
} from '../types.ts';
import { pickTimerCompletion } from './pick-timer-completion.ts';

const batchSize = 100;

// One round of work, with a transaction per timer, so one recipient's failure never touches
// another's delivery. A delivery that fails to commit is recorded as failed in a second
// transaction, so it backs off like any other, and the work throws after trying the rest.
export async function runDueTimers(
  context: WorkerContext<TimersScope>,
  handlers: Readonly<Record<string, DueHandler>>,
  deliver: DeliverDue,
  readZone: ReadZone,
): Promise<NextWake> {
  const topics = Object.keys(handlers);

  if (topics.length === 0) {
    return { nextAtMs: null };
  }

  const dueKeys = await context.read(async (tx) => {
    const rows = await tx.db
      .selectFrom('timers_timers')
      .select('key')
      .where('state', '=', 'pending')
      .where('next_try_at_ms', '<=', tx.nowMs)
      .where('topic', 'in', topics)
      .orderBy('next_try_at_ms')
      .orderBy('due_at_ms')
      .orderBy('key')
      .limit(batchSize)
      .execute();

    return rows.map((row) => row.key);
  });

  const errors: unknown[] = [];

  for (const key of dueKeys) {
    if (context.closing.aborted) {
      break;
    }

    try {
      await context.write((tx) => writeDelivery(tx, key, { handlers, deliver, readZone }));
    } catch (error) {
      errors.push(error);

      await writeUncommitted(context, key, error, errors);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, `${errors.length} timer deliveries failed to commit`);
  }

  const nextAtMs = await context.read((tx) => readNextTryAtMs(tx, topics));

  return { nextAtMs };
}

interface DeliveryPorts {
  readonly handlers: Readonly<Record<string, DueHandler>>;
  readonly deliver: DeliverDue;
  readonly readZone: ReadZone;
}

async function writeDelivery(
  tx: WriteTx<TimersScope>,
  key: string,
  ports: DeliveryPorts,
): Promise<void> {
  const delivered = await readTimer(tx.db, key);

  if (delivered?.state !== 'pending' || delivered.nextTryAtMs > tx.nowMs) {
    return;
  }

  const handler = ports.handlers[delivered.topic];

  if (handler === undefined) {
    return;
  }

  const due: Due = {
    key,
    topic: delivered.topic,
    dueAtMs: delivered.dueAtMs,
    attempt: delivered.attempts + 1,
    payload: await readTimerPayload(tx, delivered),
    missed: 0,
  };

  const repeat = await readRepeatOfTimer(tx.db, key);

  const outcome =
    repeat === undefined
      ? await runHandler(tx, ports.deliver, handler, due)
      : await runRepeat(tx, ports, { repeat, handler, due, setEventID: delivered.setEventID });

  const after = await readTimer(tx.db, key);

  const completion = pickTimerCompletion({ delivered, after, outcome, nowMs: tx.nowMs });

  if (completion !== null) {
    await tx.append(completion);
  }
}

// The table holds no payload, so the IDs stay sealed in the set event until delivery opens them.
async function readTimerPayload(tx: WriteTx<TimersScope>, timer: TimerRow): Promise<JsonObject> {
  const opened = await tx.readPayload(timer.setEventID);

  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const payload = present.payload['payload'];

      if (!isJsonObject(payload)) {
        throw new Error(`the set event of timer ${timer.key} has no payload object`);
      }

      return payload;
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`the set event of timer ${timer.key} is erased, but its row remains`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`the set event of timer ${timer.key} could not be opened: ${damaged.detail}`);
    })
    .exhaustive();
}

// The payload came from JSON, so an object here holds only JSON values.
function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Both the check and the handler are ports: a throw has already rolled back their writes.
async function runHandler(
  tx: WriteTx<TimersScope>,
  deliver: DeliverDue,
  handler: DueHandler,
  due: Due,
): Promise<HandlerOutcome> {
  try {
    return { kind: 'returned', value: await deliver(tx.wired, handler, due) };
  } catch (error) {
    return { kind: 'threw', error: String(error) };
  }
}

interface DueRepeat {
  readonly repeat: RepeatRow;
  readonly handler: DueHandler;
  readonly due: Due;
  readonly setEventID: string;
}

// The repeat arms its next time only when this one is over, so a try that waits is tried again.
function runRepeat(
  tx: WriteTx<TimersScope>,
  ports: DeliveryPorts,
  dueRepeat: DueRepeat,
): Promise<HandlerOutcome> {
  return runRepeatDue(tx, ports.readZone, {
    repeat: dueRepeat.repeat,
    dueAtMs: dueRepeat.due.dueAtMs,
    setEventID: dueRepeat.setEventID,
    run: (fired) =>
      runHandler(tx, ports.deliver, dueRepeat.handler, { ...dueRepeat.due, ...fired }),
  });
}

async function writeUncommitted(
  context: WorkerContext<TimersScope>,
  key: string,
  error: unknown,
  errors: unknown[],
): Promise<void> {
  try {
    await context.write(async (tx) => {
      const timer = await readTimer(tx.db, key);

      if (timer === undefined) {
        return;
      }

      const completion = pickTimerCompletion({
        delivered: timer,
        after: timer,
        outcome: { kind: 'threw', error: String(error) },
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

async function readNextTryAtMs(
  tx: ReadTx<TimersScope>,
  topics: readonly string[],
): Promise<number | null> {
  const next = await tx.db
    .selectFrom('timers_timers')
    .select((eb) => eb.fn.min('next_try_at_ms').as('atMs'))
    .where('state', '=', 'pending')
    .where('topic', 'in', topics)
    .executeTakeFirst();

  return next?.atMs ?? null;
}
