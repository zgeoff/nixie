import type { JsonObject, WorkContext, WriteTx } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { readTimer } from '../timers/read-timer.ts';
import type { Due, DueHandler, TimerRow } from '../types.ts';
import { parseDueResult } from './parse-due-result.ts';
import { pickTimerCompletion } from './pick-timer-completion.ts';

const batchSize = 100;

// One pass, with a transaction per timer, so one recipient's failure never touches another's
// delivery. A delivery that fails to commit is recorded as failed in a second transaction, so it
// backs off like any other, and the pass throws after trying the rest.
export function runDueTimers(
  ctx: WorkContext,
  handlers: Readonly<Record<string, DueHandler>>,
): void {
  const topics = Object.keys(handlers);

  if (topics.length === 0) {
    return;
  }

  const nowMs = ctx.clock.now();

  const dueKeys = ctx.transaction((tx) =>
    tx
      .all(
        `SELECT key FROM scheduling_timers
         WHERE state = 'pending' AND next_try_at_ms <= ? AND topic IN (${topics.map(() => '?').join(', ')})
         ORDER BY next_try_at_ms, due_at_ms, key
         LIMIT ${batchSize}`,
        nowMs,
        ...topics,
      )
      .map((row) => row['key']),
  );

  const errors: unknown[] = [];

  for (const key of dueKeys) {
    invariant(typeof key === 'string', 'a timer row has no text key');

    if (ctx.signal.aborted) {
      break;
    }

    try {
      ctx.transaction((tx) => {
        deliverTimer(tx, key, handlers);
      });
    } catch (error) {
      errors.push(error);

      recordUncommitted(ctx, key, error, errors);
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, `${errors.length} timer deliveries failed to commit`);
  }
}

function deliverTimer(
  tx: WriteTx,
  key: string,
  handlers: Readonly<Record<string, DueHandler>>,
): void {
  const delivered = readTimer(tx, key);

  if (delivered?.state !== 'pending' || delivered.nextTryAtMs > tx.nowMs) {
    return;
  }

  const handler = handlers[delivered.topic];

  if (handler === undefined) {
    return;
  }

  const due: Due = {
    key,
    topic: delivered.topic,
    dueAtMs: delivered.dueAtMs,
    attempt: delivered.attempts + 1,
    payload: readTimerPayload(tx, delivered),
  };

  const outcome = tx.attempt((scope) => parseDueResult(handler(scope, due)));
  const after = readTimer(tx, key);
  const completion = pickTimerCompletion({ delivered, after, outcome, nowMs: tx.nowMs });

  if (completion !== null) {
    tx.append(completion);
  }
}

// The table holds no payload, so the text stays sealed in the set event until delivery opens it.
function readTimerPayload(tx: WriteTx, timer: TimerRow): JsonObject {
  return match(tx.readPayload(timer.setEventID))
    .with({ kind: 'present' }, (opened) => {
      const payload = opened.payload['payload'];

      invariant(isJsonObject(payload), `the set event of timer ${timer.key} has no payload object`);

      return payload;
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`the set event of timer ${timer.key} is erased, but its row remains`);
    })
    .with({ kind: 'damaged' }, (opened) => {
      throw new Error(`the set event of timer ${timer.key} could not be opened: ${opened.detail}`);
    })
    .exhaustive();
}

// The payload came from JSON, so an object here holds only JSON values.
function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordUncommitted(ctx: WorkContext, key: string, error: unknown, errors: unknown[]): void {
  try {
    ctx.transaction((tx) => {
      const timer = readTimer(tx, key);

      if (timer === undefined) {
        return;
      }

      const outcome = { kind: 'threw', error: String(error) } as const;

      const completion = pickTimerCompletion({
        delivered: timer,
        after: timer,
        outcome,
        nowMs: tx.nowMs,
      });

      if (completion !== null) {
        tx.append(completion);
      }
    });
  } catch (recordError) {
    errors.push(recordError);
  }
}
