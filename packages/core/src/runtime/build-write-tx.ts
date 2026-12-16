import { describeError } from '../describe-error.ts';
import type { Actor, Attempt, EventLog, PayloadOpened, Sql, WriteTx } from '../types.ts';
import { freezeDeep } from './freeze-deep.ts';
import { isReadStatement } from './is-read-statement.ts';

export interface TxScope {
  readonly log: EventLog;
  readonly actor: Actor;
  readonly nowMs: number;

  // The name of each installed feature, whose events readPayload may open.
  readonly features: ReadonlySet<string>;

  // Payloads opened in this transaction, reused until it erases. Never kept across transactions.
  readonly opened: Map<string, PayloadOpened>;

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

      scope.opened.clear();

      return erased;
    },
    readPayload: (eventID) => {
      const reused = scope.opened.get(eventID);

      if (reused !== undefined) {
        return reused;
      }

      const opened = freezeDeep(openPayload(sql, scope, eventID));

      scope.opened.set(eventID, opened);

      return opened;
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

function openPayload(sql: Sql, scope: TxScope, eventID: string): PayloadOpened {
  let kind: string;

  try {
    const envelope = scope.log.readEvent(sql, eventID);

    if (envelope === null) {
      throw new UnknownEventError(eventID);
    }

    kind = envelope.kind;
  } catch (error) {
    if (error instanceof UnknownEventError) {
      throw error;
    }

    return { kind: 'damaged', detail: describeError(error) };
  }

  const [prefix = ''] = kind.split('.');

  if (!scope.features.has(prefix)) {
    throw new Error(`open the payload of an installed feature's event, not a ${kind} event`);
  }

  try {
    const read = scope.log.readPayload(sql, eventID);

    if (read.kind === 'present') {
      return { kind: 'present', payload: read.payload };
    }

    if (read.kind === 'erased') {
      return { kind: 'erased' };
    }

    throw new UnknownEventError(eventID);
  } catch (error) {
    if (error instanceof UnknownEventError) {
      throw error;
    }

    return { kind: 'damaged', detail: describeError(error) };
  }
}

class UnknownEventError extends Error {
  override readonly name = 'UnknownEventError';

  constructor(eventID: string) {
    super(`open the payload of an event in the log, not ${eventID}`);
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
