import type { Sql } from '@heynixie/storage';
import type { LogInternals } from '../log-internals.ts';
import { findLogInternals } from '../log-internals.ts';
import { buildStoredPayload } from '../log/build-stored-payload.ts';
import { findDraftIssue } from '../log/find-draft-issue.ts';
import { findKeyRingIssue } from '../log/find-key-ring-issue.ts';
import { findRowField, getRowField } from '../log/get-row-field.ts';
import { readAttachmentOf, readEnvelope, readPayloadOf } from '../log/read-envelope.ts';
import type { EventRecord } from '../log/write-event-record.ts';
import { writeEventRecord } from '../log/write-event-record.ts';
import { applyToProjections, forgetInProjections } from '../projections/apply-to-projections.ts';
import { writeAbsentProjectionsStale } from '../projections/write-absent-projections-stale.ts';
import type {
  AttachmentDraft,
  EventEnvelope,
  EventLog,
  JsonObject,
  Ref,
  Reference,
} from '../types.ts';

interface ImportedContent {
  readonly kind: 'present';
  readonly payload: JsonObject;
  readonly attachments?: readonly AttachmentDraft[];

  // A random ID the source already gave this event's key. Leave it out to mint one.
  readonly keyID?: string;
}

// An event the source had already erased: it keeps its envelope and has no payload or attachments.
interface ImportedErasure {
  readonly kind: 'erased';
  readonly erasedAtMs: number | null;
}

// One event from an earlier system, with the identity, time and order it had there.
export interface ImportRecord {
  readonly eventID: string;

  // Gaps are allowed, and each must be above every seq already in the log. Leave it out to take the next.
  readonly seq?: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: Ref;
  readonly references?: readonly Reference[];
  readonly open?: JsonObject;
  readonly content: ImportedContent | ImportedErasure;
}

export type ImportRefusal =
  | 'native-events'
  | 'invalid'
  | 'conflict'
  | 'out-of-order'
  | 'reserved-kind';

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
export function importEvents(
  sql: Sql,
  log: EventLog,
  records: readonly ImportRecord[],
): ImportResult {
  const internals = findLogInternals(log);

  if (internals === undefined) {
    throw new Error('importEvents needs a log from openEventLog');
  }

  const native = sql.get("SELECT event_id FROM events_log WHERE origin = 'native' LIMIT 1");

  if (native !== undefined) {
    return {
      kind: 'refused',
      reason: 'native-events',
      eventID: getRowField(native, 'event_id', 'text'),
      detail:
        'the log already holds events from a running host; import only into a freshly staged store',
    };
  }

  const keyRingIssue = findKeyRingIssue(log.checkKeyRing(sql));

  if (keyRingIssue !== undefined) {
    throw new Error(`cannot import: ${keyRingIssue}`);
  }

  try {
    return sql.savepoint((inner) => writeImportBatch(inner, internals, records));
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

function writeImportBatch(
  sql: Sql,
  internals: LogInternals,
  records: readonly ImportRecord[],
): ImportResult {
  let imported = 0;
  let skipped = 0;

  for (const record of records) {
    refuseInvalidRecord(record);

    const existing = readEnvelope(sql, record.eventID);

    if (existing === null) {
      writeImportedRecord(sql, internals, record);

      imported += 1;
    } else {
      const difference = readDifference(sql, internals, existing, record);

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

// Every later event takes the next seq, and each seq must stay a safe integer to be read back, so
// an import keeps below 2^48 and leaves the space above it to native events.
const MAX_IMPORTED_SEQ = 2 ** 48;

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

  const issue = findDraftIssue({
    eventID: record.eventID,
    atMs: record.atMs,
    actorID: record.actorID,
    kind: record.kind,
    subject: record.subject,
    references: record.references ?? [],
    payload: content.kind === 'present' ? content.payload : {},
    ...(record.open === undefined ? {} : { open: record.open }),
    attachments: content.kind === 'present' ? (content.attachments ?? []) : [],
  });

  if (issue !== undefined) {
    throw new ImportRefusedError('invalid', recordEventID, issue);
  }

  if (record.kind.startsWith(RESERVED_PREFIX)) {
    throw new ImportRefusedError(
      'reserved-kind',
      record.eventID,
      `${record.kind} is a kind the log writes itself`,
    );
  }

  if (
    record.seq !== undefined &&
    (!Number.isSafeInteger(record.seq) || record.seq < 1 || record.seq >= MAX_IMPORTED_SEQ)
  ) {
    throw new ImportRefusedError(
      'invalid',
      record.eventID,
      `set seq to a whole number from 1 to ${MAX_IMPORTED_SEQ - 1}, or leave it out`,
    );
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

  const keyID: unknown = content.kind === 'present' ? content.keyID : undefined;

  if (keyID !== undefined && (typeof keyID !== 'string' || keyID === '')) {
    throw new ImportRefusedError(
      'invalid',
      record.eventID,
      'set keyID to a non-empty string, or leave it out',
    );
  }
}

function writeImportedRecord(sql: Sql, internals: LogInternals, record: ImportRecord): void {
  const headRow = sql.get('SELECT MAX(seq) AS seq FROM events_log');
  const head = headRow === undefined ? 0 : (findRowField(headRow, 'seq', 'integer') ?? 0);

  if (record.seq !== undefined && record.seq <= head) {
    throw new ImportRefusedError(
      'out-of-order',
      record.eventID,
      `seq ${record.seq} is not above the log's last seq ${head}`,
    );
  }

  if (record.seq === undefined && head + 1 >= MAX_IMPORTED_SEQ) {
    throw new ImportRefusedError(
      'invalid',
      record.eventID,
      `the next seq would reach ${MAX_IMPORTED_SEQ}, the space kept for native events`,
    );
  }

  const attachments = record.content.kind === 'present' ? (record.content.attachments ?? []) : [];

  const takenAttachment = attachments.find((attachment) =>
    sql.get(
      'SELECT attachment_id FROM events_attachments WHERE attachment_id = ?',
      attachment.attachmentID,
    ),
  );

  if (takenAttachment !== undefined) {
    throw new ImportRefusedError(
      'conflict',
      record.eventID,
      `attachment ${takenAttachment.attachmentID} already belongs to another event in the log`,
    );
  }

  const keyID = record.content.kind === 'present' ? record.content.keyID : undefined;

  if (keyID !== undefined && sql.get('SELECT key_id FROM events_keys WHERE key_id = ?', keyID)) {
    throw new ImportRefusedError(
      'conflict',
      record.eventID,
      `key ${keyID} already belongs to another event in the log`,
    );
  }

  const stored = toEventRecord(record);
  const envelope = writeEventRecord(sql, internals.keyRing, stored);

  // An erased record reaches projections the way a rebuild replays it, so both leave the same rows.
  if (stored.content.kind === 'present') {
    applyToProjections(sql, internals.projections, envelope, stored.content.payload);
  } else {
    forgetInProjections(sql, internals.projections, envelope);
  }

  writeAbsentProjectionsStale(sql, internals.projections, envelope.kind);
}

function toEventRecord(record: ImportRecord): EventRecord {
  const content = record.content;

  const stored: EventRecord['content'] =
    content.kind === 'present'
      ? {
          kind: 'present',
          payload: buildStoredPayload(content.payload),
          attachments: content.attachments ?? [],
          keyID: content.keyID ?? null,
        }
      : { kind: 'erased', erasedAtMs: content.erasedAtMs };

  return {
    eventID: record.eventID,
    seq: record.seq ?? null,
    atMs: record.atMs,
    actorID: record.actorID,
    kind: record.kind,
    subject: { type: record.subject.type, id: record.subject.id },
    references: buildStoredReferences(record),
    open: record.open ?? null,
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
  sql: Sql,
  internals: LogInternals,
  existing: EventEnvelope,
  record: ImportRecord,
): string | undefined {
  const envelopeChecks: readonly [string, boolean][] = [
    ['origin', existing.origin === 'imported'],
    ['seq', record.seq === undefined || existing.seq === record.seq],
    ['timestamp', existing.atMs === record.atMs],
    ['actor', existing.actorID === record.actorID],
    ['kind', existing.kind === record.kind],
    ['subject', isSameJson(existing.subject, { type: record.subject.type, id: record.subject.id })],
    ['references', isSameJson(existing.references, buildStoredReferences(record))],
    ['open part', isSameJson(existing.open, record.open ?? null)],
  ];

  const mismatch = envelopeChecks.find(([, same]) => !same);

  if (mismatch !== undefined) {
    return mismatch[0];
  }

  return readContentDifference(sql, internals, existing, record);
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

function readContentDifference(
  sql: Sql,
  internals: LogInternals,
  existing: EventEnvelope,
  record: ImportRecord,
): string | undefined {
  const content = record.content;

  if (content.kind === 'erased') {
    const sameErasure =
      existing.payload.kind === 'erased' && existing.payload.erasedAtMs === content.erasedAtMs;

    return sameErasure ? undefined : 'erasure';
  }

  if (content.keyID !== undefined) {
    const stored = sql.get('SELECT key_id FROM events_log WHERE event_id = ?', record.eventID);

    if (stored === undefined || findRowField(stored, 'key_id', 'text') !== content.keyID) {
      return 'key ID';
    }
  }

  const payload = readPayloadOf(sql, internals.keyRing, record.eventID);

  if (payload.kind !== 'present' || !isSameJson(payload.payload, content.payload)) {
    return 'payload';
  }

  const attachments = content.attachments ?? [];
  const storedIDs = existing.attachments.map((attachment) => attachment.attachmentID);
  const givenIDs = attachments.map((attachment) => attachment.attachmentID);

  if (!isSameJson(storedIDs, givenIDs)) {
    return 'attachments';
  }

  const changed = attachments.some((attachment) => {
    const stored = readAttachmentOf(sql, internals.keyRing, attachment.attachmentID);

    return (
      stored.kind !== 'present' || !Buffer.from(stored.bytes).equals(Buffer.from(attachment.bytes))
    );
  });

  return changed ? 'attachments' : undefined;
}
