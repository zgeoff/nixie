import type { WriteTransaction } from '@heynixie/storage';
import { match } from 'ts-pattern';
import type { LogInternals } from '../log-internals.ts';
import { findLogInternals } from '../log-internals.ts';
import { buildStoredPayload } from '../log/build-stored-payload.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { findDraftIssue } from '../log/find-draft-issue.ts';
import { findKeyRingIssue } from '../log/find-key-ring-issue.ts';
import { readEnvelope, readPayloadOf } from '../log/read-envelope.ts';
import type { EventRecord } from '../log/write-event-record.ts';
import { writeEventRecord } from '../log/write-event-record.ts';
import { applyToProjections } from '../projections/apply-to-projections.ts';
import { forgetInProjections } from '../projections/forget-in-projections.ts';
import { writeAbsentProjectionsStale } from '../projections/write-absent-projections-stale.ts';
import type { EventEnvelope, EventLog, JsonObject, Reference, SubjectRef } from '../types.ts';

interface ImportedContent {
  readonly kind: 'present';
  readonly payload: JsonObject;
}

// An event the source had already erased: it keeps its envelope and has no payload or attachments.
interface ImportedErasure {
  readonly kind: 'erased';
  readonly erasedAtMs: number | null;
}

// One event from an earlier system, with the identity and time it had there.
export interface ImportRecord {
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: SubjectRef;
  readonly shortID?: string;
  readonly references?: readonly Reference[];
  readonly clear?: JsonObject;
  readonly content: ImportedContent | ImportedErasure;
}

export type ImportRefusal = 'native-events' | 'invalid' | 'conflict' | 'reserved-kind';

export type ImportResult =
  | { readonly kind: 'imported'; readonly imported: number; readonly skipped: number }
  | {
      readonly kind: 'refused';
      readonly reason: ImportRefusal;
      readonly eventID: string | null;
      readonly detail: string;
    };

// Writes the records in order inside the caller's transaction, applying each present one to the
// projections that list its kind. A record already imported with the same content is skipped, and
// any refusal keeps none of the batch.
export async function importEvents(
  tx: WriteTransaction,
  log: EventLog,
  records: readonly ImportRecord[],
): Promise<ImportResult> {
  const internals = findLogInternals(log);

  if (internals === undefined) {
    throw new Error('importEvents needs a log from openEventLog');
  }

  const native = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where('origin', '=', 'native')
    .executeTakeFirst();

  if (native !== undefined) {
    return {
      kind: 'refused',
      reason: 'native-events',
      eventID: native.event_id,
      detail:
        'the log already holds events from a running host; import only into a freshly staged store',
    };
  }

  const keyRingCheck = await log.checkKeyRing(tx);

  const keyRingIssue = findKeyRingIssue(keyRingCheck);

  if (keyRingIssue !== null) {
    throw new Error(`cannot import: ${keyRingIssue}`);
  }

  try {
    return await tx.withSavepoint((inner) => writeImportBatch(inner, internals, records));
  } catch (error) {
    if (error instanceof ImportRefusedError) {
      return {
        kind: 'refused',
        reason: error.reason,
        eventID: error.eventID,
        detail: error.message,
      };
    }

    throw error;
  }
}

class ImportRefusedError extends Error {
  readonly reason: ImportRefusal;

  readonly eventID: string | null;

  constructor(reason: ImportRefusal, eventID: string | null, detail: string) {
    super(detail);

    this.name = 'ImportRefusedError';
    this.reason = reason;
    this.eventID = eventID;
  }
}

async function writeImportBatch(
  tx: WriteTransaction,
  internals: LogInternals,
  records: readonly ImportRecord[],
): Promise<ImportResult> {
  let imported = 0;
  let skipped = 0;

  for (const record of records) {
    refuseInvalidRecord(record);

    const existing = await readEnvelope(tx, record.eventID);

    if (existing === null) {
      await writeImportedRecord(tx, internals, record);

      imported += 1;
    } else {
      const difference = await readDifference(tx, internals, existing, record);

      if (difference !== undefined) {
        const detail = `event ${record.eventID} is already in the log with a different ${difference}`;

        throw new ImportRefusedError('conflict', record.eventID, detail);
      }

      skipped += 1;
    }
  }

  return { kind: 'imported', imported, skipped };
}

const RESERVED_PREFIX = 'events.';

function refuseInvalidRecord(record: ImportRecord): void {
  const content = record.content;
  const recordEventID = typeof record.eventID === 'string' ? record.eventID : null;
  const contentValue: unknown = content;

  if (typeof contentValue !== 'object' || contentValue === null) {
    throw new ImportRefusedError('invalid', recordEventID, 'set content to an object');
  }

  const contentKind: unknown = content.kind;

  if (contentKind !== 'present' && contentKind !== 'erased') {
    throw new ImportRefusedError(
      'invalid',
      recordEventID,
      "set content.kind to 'present' or 'erased'",
    );
  }

  // A reserved kind owns no subject a source record can name, so the draft check would hide why.
  if (typeof record.kind === 'string' && record.kind.startsWith(RESERVED_PREFIX)) {
    throw new ImportRefusedError(
      'reserved-kind',
      recordEventID,
      `${record.kind} is a kind the log writes itself`,
    );
  }

  const issue = findDraftIssue({
    eventID: record.eventID,
    atMs: record.atMs,
    actorID: record.actorID,
    kind: record.kind,
    subject: record.subject,
    ...(record.shortID === undefined ? {} : { shortID: record.shortID }),
    references: record.references ?? [],
    payload: content.kind === 'present' ? content.payload : {},
    ...(record.clear === undefined ? {} : { clear: record.clear }),
  });

  if (issue !== undefined) {
    throw new ImportRefusedError('invalid', recordEventID, issue);
  }

  if (
    content.kind === 'erased' &&
    content.erasedAtMs !== null &&
    !Number.isSafeInteger(content.erasedAtMs)
  ) {
    throw new ImportRefusedError(
      'invalid',
      record.eventID,
      'set erasedAtMs to whole milliseconds, or null when unknown',
    );
  }
}

// Every later event takes the next seq, and each seq must stay a safe integer to be read back, so
// an import keeps below 2^48 and leaves the space above it to native events.
const MAX_IMPORTED_SEQ = 2 ** 48;

async function writeImportedRecord(
  tx: WriteTransaction,
  internals: LogInternals,
  record: ImportRecord,
): Promise<void> {
  const db = EVENTS_OWNER.toTables(tx);

  const headRow = await db
    .selectFrom('events_log')
    .select((eb) => eb.fn.max('seq').as('seq'))
    .executeTakeFirst();

  const head = headRow?.seq ?? 0;

  if (head + 1 >= MAX_IMPORTED_SEQ) {
    throw new ImportRefusedError(
      'invalid',
      record.eventID,
      `the next seq would reach ${MAX_IMPORTED_SEQ}, the space kept for native events`,
    );
  }

  if (record.shortID !== undefined) {
    const held = await db
      .selectFrom('events_short_ids')
      .selectAll()
      .where((eb) =>
        eb.or([
          eb('short_id', '=', record.shortID ?? ''),
          eb.and([
            eb('subject_type', '=', record.subject.type),
            eb('subject_id', '=', record.subject.id),
          ]),
        ]),
      )
      .execute();

    const clash = held.find(
      (row) =>
        row.short_id !== record.shortID ||
        row.subject_type !== record.subject.type ||
        row.subject_id !== record.subject.id,
    );

    if (clash !== undefined) {
      throw new ImportRefusedError(
        'conflict',
        record.eventID,
        `short ID ${record.shortID} clashes with ${clash.short_id} on ${clash.subject_type} ${clash.subject_id}`,
      );
    }
  }

  const stored = toEventRecord(record);

  const envelope = await writeEventRecord(tx, internals, stored);

  // An erased record reaches projections the way a rebuild replays it, so both leave the same rows.
  await (stored.content.kind === 'present'
    ? applyToProjections(tx, internals.projections, envelope, stored.content.payload)
    : forgetInProjections(tx, internals.projections, envelope));

  await writeAbsentProjectionsStale(tx, internals.projections, [envelope.kind]);

  match(stored.content)
    .with({ kind: 'present' }, (content) => {
      internals.memory.queueApply(tx, { ...envelope, data: content.payload });
    })
    .with({ kind: 'erased' }, () => {
      internals.memory.queueForget(tx, envelope);
    })
    .exhaustive();
}

function toEventRecord(record: ImportRecord): EventRecord {
  const content = record.content;

  const stored: EventRecord['content'] =
    content.kind === 'present'
      ? {
          kind: 'present',
          payload: buildStoredPayload(content.payload),
          attachments: [],
        }
      : { kind: 'erased', erasedAtMs: content.erasedAtMs };

  return {
    eventID: record.eventID,
    atMs: record.atMs,
    actorID: record.actorID,
    kind: record.kind,
    subject: { type: record.subject.type, id: record.subject.id },
    shortID: record.shortID ?? null,
    references: buildStoredReferences(record),
    clear: record.clear ?? {},
    origin: 'imported',
    content: stored,
  };
}

// The fields the log stores for each reference, so a retry compares what the first import kept.
function buildStoredReferences(record: ImportRecord): Reference[] {
  return (record.references ?? []).map((reference) => ({
    role: reference.role,
    target: { type: reference.target.type, id: reference.target.id },
  }));
}

// Names the first part where the stored event and the record disagree, or undefined when they match.
function readDifference(
  tx: WriteTransaction,
  internals: LogInternals,
  existing: EventEnvelope,
  record: ImportRecord,
): Promise<string | undefined> {
  const envelopeChecks: readonly [string, boolean][] = [
    ['origin', existing.origin === 'imported'],
    ['timestamp', existing.atMs === record.atMs],
    ['actor', existing.actorID === record.actorID],
    ['kind', existing.kind === record.kind],
    ['subject', isSameJson(existing.subject, { type: record.subject.type, id: record.subject.id })],
    ['references', isSameJson(existing.references, buildStoredReferences(record))],
    ['short ID', record.shortID === undefined || existing.shortID === record.shortID],
    ['clear fields', isSameJson(existing.clear, record.clear ?? {})],
  ];

  const mismatch = envelopeChecks.find(([, same]) => !same);

  if (mismatch !== undefined) {
    return Promise.resolve(mismatch[0]);
  }

  return readContentDifference(tx, internals, existing, record);
}

function isSameJson(left: unknown, right: unknown): boolean {
  return formatCanonicalJson(left) === formatCanonicalJson(right);
}

function formatCanonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (typeof inner !== 'object' || inner === null || Array.isArray(inner)) {
      return inner;
    }

    // Sort by code unit, because a locale-aware sort ranks distinct keys as equal.
    const entries = Object.entries(inner).toSorted(([left], [right]) =>
      compareCodeUnits(left, right),
    );

    return Object.fromEntries(entries);
  });
}

function compareCodeUnits(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

async function readContentDifference(
  tx: WriteTransaction,
  internals: LogInternals,
  existing: EventEnvelope,
  record: ImportRecord,
): Promise<string | undefined> {
  const content = record.content;

  if (content.kind === 'erased') {
    const sameErasure =
      existing.payload.kind === 'erased' && existing.payload.erasedAtMs === content.erasedAtMs;

    return sameErasure ? undefined : 'erasure';
  }

  const payload = await readPayloadOf(tx, internals.keyRing, record.eventID);

  if (payload.kind !== 'present' || !isSameJson(payload.payload, content.payload)) {
    return 'payload';
  }

  return existing.attachments.length === 0 ? undefined : 'attachments';
}
