import { describeError } from '../describe-error.ts';
import type { Actor, Attempt, EventLog, Sql, WriteTx } from '../types.ts';
import { isReadStatement } from './is-read-statement.ts';

export interface TxScope {
  readonly log: EventLog;
  readonly actor: Actor;
  readonly nowMs: number;

  // Set when the transaction erased, so core scrubs the store after it commits.
  readonly erasures: { count: number };
}

// Reads go straight to SQL, and only a SELECT reads. Every write goes through the log, so the
// feature's projections change its tables in this same transaction.
export function buildWriteTx(sql: Sql, scope: TxScope): WriteTx {
  const tx: WriteTx = {
    actor: scope.actor,
    nowMs: scope.nowMs,
    get: (text, ...params) => {
      refuseWrite(text);

      return sql.get(text, ...params);
    },
    all: (text, ...params) => {
      refuseWrite(text);

      return sql.all(text, ...params);
    },
    newID: () => crypto.randomUUID(),
    append: (draft) =>
      scope.log.append(sql, {
        ...draft,
        eventID: crypto.randomUUID(),
        actorID: scope.actor.actorID,
        atMs: scope.nowMs,
      }),
    erase: (target) => {
      const erased = scope.log.erase(sql, target, {
        actorID: scope.actor.actorID,
        atMs: scope.nowMs,
      });

      scope.erasures.count += 1;

      return erased;
    },
    attempt: <T>(work: (inner: WriteTx) => T): Attempt<T> => {
      try {
        const value = sql.savepoint((inner) => runSynchronously(work, buildWriteTx(inner, scope)));

        return { kind: 'returned', value };
      } catch (error) {
        return { kind: 'threw', error: describeError(error) };
      }
    },
  };

  return Object.freeze(tx);
}

function refuseWrite(text: string): void {
  if (!isReadStatement(text)) {
    throw new Error('read with a SELECT, and write only by appending an event');
  }
}

// A promise would let work write after its savepoint or transaction ends, so core refuses it and
// rolls the scope back.
export function runSynchronously<T>(work: (tx: WriteTx) => T, tx: WriteTx): T {
  const value = work(tx);

  if (isThenable(value)) {
    void settleQuietly(value);
    throw new Error('run synchronously: return a value, not a promise');
  }

  return value;
}

// The refused promise may still reject; its error has nowhere to go once the scope rolled back.
async function settleQuietly(value: PromiseLike<unknown>): Promise<void> {
  try {
    await value;
  } catch {
    // The run already failed with a clearer error.
  }
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}
