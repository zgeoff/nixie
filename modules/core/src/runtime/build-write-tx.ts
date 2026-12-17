import { isDamagedRecord } from '@heynixie/events';
import { describeError } from '../describe-error.ts';
import { readHeldPayload } from '../holds/read-held-payload.ts';
import { getText } from '../rows/get-text.ts';
import type {
  Actor,
  AttachmentOpened,
  Attempt,
  EventLog,
  HoldScope,
  KeyRing,
  PayloadOpened,
  Sql,
  WriteTx,
} from '../types.ts';
import { freezeDeep } from './freeze-deep.ts';
import { isReadStatement } from './is-read-statement.ts';

export interface TxScope {
  readonly log: EventLog;
  readonly keyRing: KeyRing;
  readonly actor: Actor;

  // The feature whose code runs in the transaction, or null when core writes its own events.
  readonly feature: string | null;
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
    fingerprint: (value) => fingerprintText(scope, value),
    readPayload: (eventID) => {
      const reused = scope.opened.get(eventID);

      if (reused !== undefined) {
        return reused;
      }

      const opened = freezeDeep(openPayload(sql, scope, eventID));

      scope.opened.set(eventID, opened);

      return opened;
    },
    readAttachment: (eventID, attachmentID) => openAttachment(sql, scope, eventID, attachmentID),
    withdrawHolds: (holdScope) => {
      const eventIDs = readScopedHolds(sql, scope, holdScope);

      for (const eventID of eventIDs) {
        tx.erase({ eventID });
      }

      return eventIDs.length;
    },
    attempt: <T>(work: (inner: WriteTx) => T): Attempt<T> => {
      // The scope reads through its own copy of the opened payloads, which a roll back discards.
      const scoped: TxScope = { ...scope, opened: new Map(scope.opened) };

      try {
        const value = sql.savepoint((inner) => runSynchronously(work, buildWriteTx(inner, scoped)));

        scope.opened.clear();

        for (const [eventID, opened] of scoped.opened) {
          scope.opened.set(eventID, opened);
        }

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

// Hashes the UTF-16 code units, so no two strings share bytes: UTF-8 would turn every lone
// surrogate into the same replacement character.
function fingerprintText(scope: TxScope, value: string): string {
  if (scope.feature === null) {
    throw new Error("fingerprint text inside a feature's transaction");
  }

  const digest = scope.keyRing.fingerprint(scope.feature, Buffer.from(value, 'utf16le'));

  return Buffer.from(digest).toString('hex');
}

// Only a damaged record reads as damaged. A store error is not damage, so it throws and fails the
// transaction.
function openPayload(sql: Sql, scope: TxScope, eventID: string): PayloadOpened {
  try {
    const envelope = scope.log.readEvent(sql, eventID);

    if (envelope === null) {
      throw new Error(`open the payload of an event in the log, not ${eventID}`);
    }

    const [prefix = ''] = envelope.kind.split('.');

    if (!scope.features.has(prefix)) {
      throw new Error(
        `open the payload of an installed feature's event, not a ${envelope.kind} event`,
      );
    }

    const read = scope.log.readPayload(sql, eventID);

    if (read.kind === 'missing') {
      throw new Error(`open the payload of an event in the log, not ${eventID}`);
    }

    return read.kind === 'present'
      ? { kind: 'present', payload: read.payload }
      : { kind: 'erased' };
  } catch (error) {
    if (isDamagedRecord(error)) {
      return { kind: 'damaged', detail: describeError(error) };
    }

    throw error;
  }
}

// A feature opens only its own events' attachments. An erased event has none left, so erasure reads
// from the event, and an attachment of another event throws as a caller's mistake.
function openAttachment(
  sql: Sql,
  scope: TxScope,
  eventID: string,
  attachmentID: string,
): AttachmentOpened {
  try {
    const envelope = scope.log.readEvent(sql, eventID);
    const [prefix = ''] = envelope?.kind.split('.') ?? [];

    if (envelope === null || scope.feature === null || prefix !== scope.feature) {
      throw new Error(`open an attachment of this feature's own event, not of ${eventID}`);
    }

    if (scope.log.readPayload(sql, eventID).kind === 'erased') {
      return { kind: 'erased' };
    }

    const owner = sql.get(
      'SELECT event_id FROM events_attachments WHERE attachment_id = ?',
      attachmentID,
    );

    const read = scope.log.readAttachment(sql, attachmentID);

    if (owner?.['event_id'] !== eventID || read.kind === 'missing') {
      throw new Error(`open an attachment of the event ${eventID}, not ${attachmentID}`);
    }

    return { kind: 'present', bytes: new Uint8Array(read.bytes) };
  } catch (error) {
    if (isDamagedRecord(error)) {
      return { kind: 'damaged', detail: describeError(error) };
    }

    throw error;
  }
}

// The held event of each pending hold whose recorded context holds every key of the scope. Erasing
// that event withdraws the hold.
function readScopedHolds(sql: Sql, scope: TxScope, holdScope: HoldScope): string[] {
  const keys = (['taskID', 'jobID'] as const).filter((key) => holdScope[key] !== undefined);

  if (keys.length === 0) {
    throw new Error('withdraw holds by a taskID or a jobID');
  }

  return sql
    .all(
      `SELECT held_event_id FROM core_holds AS hold WHERE NOT EXISTS
         (SELECT 1 FROM core_settlements AS settled WHERE settled.hold_id = hold.hold_id)`,
    )
    .map((row) => getText(row, 'held_event_id'))
    .filter((eventID) => {
      const held = readHeldPayload(scope.log, sql, eventID);

      return held.kind === 'present' && keys.every((key) => held.context[key] === holdScope[key]);
    });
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
