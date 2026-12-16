import type { Sql, SqlRow, SqlValue } from '@heynixie/storage';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { unsealBytes } from '../crypto/seal-bytes.ts';
import type {
  AttachmentRead,
  EventEnvelope,
  JsonObject,
  KeyRing,
  PayloadRead,
  Ref,
} from '../types.ts';
import { isJsonObject } from './find-draft-issue.ts';
import { findRowField, getRowField } from './get-row-field.ts';

export function readEnvelope(sql: Sql, eventID: string): EventEnvelope | null {
  const row = readLogRow(sql, eventID);

  if (row === null) {
    return null;
  }

  return readEnvelopeOfRow(sql, row);
}

interface LogRow {
  seq: number;
  event_id: string;
  at_ms: number;
  actor_id: string;
  kind: string;
  subject_type: string;
  subject_id: string;
  open: string | null;
  origin: 'native' | 'imported';
  key_id: string | null;

  // Checked only when the payload is opened, so a damaged value never hides the event's envelope.
  payload: SqlValue;
  erased: number;
  erased_at_ms: number | null;
}

const LOG_COLUMNS =
  'seq, event_id, at_ms, actor_id, kind, subject_type, subject_id, open, origin, key_id, payload, erased, erased_at_ms';

function readLogRow(sql: Sql, eventID: string): LogRow | null {
  const row = sql.get(`SELECT ${LOG_COLUMNS} FROM events_log WHERE event_id = ?`, eventID);

  if (row === undefined) {
    return null;
  }

  return parseLogRow(row);
}

function parseLogRow(row: SqlRow): LogRow {
  const origin = getRowField(row, 'origin', 'text');

  if (origin !== 'native' && origin !== 'imported') {
    throw new Error(`column origin holds ${origin}`);
  }

  return {
    seq: getRowField(row, 'seq', 'integer'),
    event_id: getRowField(row, 'event_id', 'text'),
    at_ms: getRowField(row, 'at_ms', 'integer'),
    actor_id: getRowField(row, 'actor_id', 'text'),
    kind: getRowField(row, 'kind', 'text'),
    subject_type: getRowField(row, 'subject_type', 'text'),
    subject_id: getRowField(row, 'subject_id', 'text'),
    open: findRowField(row, 'open', 'text'),
    origin,
    key_id: findRowField(row, 'key_id', 'text'),
    payload: row['payload'] ?? null,
    erased: getRowField(row, 'erased', 'integer'),
    erased_at_ms: findRowField(row, 'erased_at_ms', 'integer'),
  };
}

function readEnvelopeOfRow(sql: Sql, row: LogRow): EventEnvelope {
  const references = sql
    .all(
      'SELECT role, target_type, target_id FROM events_references WHERE event_id = ? ORDER BY position',
      row.event_id,
    )
    .map((reference) => ({
      role: getRowField(reference, 'role', 'text'),
      target: {
        type: getRowField(reference, 'target_type', 'text'),
        id: getRowField(reference, 'target_id', 'text'),
      },
    }));

  const attachments = sql
    .all(
      'SELECT attachment_id, size_bytes FROM events_attachments WHERE event_id = ? ORDER BY position',
      row.event_id,
    )
    .map((attachment) => ({
      attachmentID: getRowField(attachment, 'attachment_id', 'text'),
      sizeBytes: getRowField(attachment, 'size_bytes', 'integer'),
    }));

  const payload: EventEnvelope['payload'] =
    row.erased === 1 ? { kind: 'erased', erasedAtMs: row.erased_at_ms } : { kind: 'present' };

  return {
    eventID: row.event_id,
    seq: row.seq,
    atMs: row.at_ms,
    actorID: row.actor_id,
    kind: row.kind,
    subject: { type: row.subject_type, id: row.subject_id },
    references,
    open: parseOpenPart(row),
    origin: row.origin,
    payload,
    attachments,
  };
}

function parseOpenPart(row: LogRow): JsonObject | null {
  if (row.open === null) {
    return null;
  }

  return parseJsonObject(new TextEncoder().encode(row.open), `open part of ${row.event_id}`);
}

export interface EnvelopeQuery {
  readonly afterSeq: number;
  readonly limit: number;
  readonly subject: Ref | null;
  readonly kinds: readonly string[] | null;
}

export function readEnvelopes(sql: Sql, query: EnvelopeQuery): EventEnvelope[] {
  const conditions = ['seq > ?'];
  const params: (string | number)[] = [query.afterSeq];

  if (query.subject !== null) {
    conditions.push('subject_type = ? AND subject_id = ?');
    params.push(query.subject.type, query.subject.id);
  }

  if (query.kinds !== null) {
    conditions.push(`kind IN (${query.kinds.map(() => '?').join(', ')})`);
    params.push(...query.kinds);
  }

  const rows = sql.all(
    `SELECT ${LOG_COLUMNS} FROM events_log WHERE ${conditions.join(' AND ')} ORDER BY seq LIMIT ?`,
    ...params,
    query.limit,
  );

  return rows.map((row) => readEnvelopeOfRow(sql, parseLogRow(row)));
}

export function readPayloadOf(sql: Sql, keyRing: KeyRing, eventID: string): PayloadRead {
  const row = readLogRow(sql, eventID);

  if (row === null) {
    return { kind: 'missing' };
  }

  const attachmentIDs = sql
    .all(
      'SELECT attachment_id FROM events_attachments WHERE event_id = ? ORDER BY position',
      eventID,
    )
    .map((attachment) => getRowField(attachment, 'attachment_id', 'text'));

  // The schema's checks run only on writes, so a damaged file can mark an event erased and keep its
  // content. Reading that as erased would let a rebuild forget rows with no error.
  if (row.erased === 1) {
    if (row.key_id !== null || row.payload !== null || attachmentIDs.length > 0) {
      throw new Error(
        `event ${eventID} is damaged: it is marked erased but still holds its key, payload or attachments`,
      );
    }

    return { kind: 'erased', erasedAtMs: row.erased_at_ms };
  }

  if (row.key_id === null || !(row.payload instanceof Uint8Array)) {
    throw new Error(`event ${eventID} has no sealed payload but is not erased`);
  }

  const dataKey = readDataKey(sql, keyRing, row.key_id);

  const plain = unsealBytes(
    dataKey,
    row.payload,
    buildSealContext(row.event_id, row.kind, { attachmentIDs }),
  );

  return { kind: 'present', payload: parseJsonObject(plain, `payload of ${eventID}`) };
}

export function readAttachmentOf(sql: Sql, keyRing: KeyRing, attachmentID: string): AttachmentRead {
  const attachment = sql.get(
    'SELECT event_id, position, content FROM events_attachments WHERE attachment_id = ?',
    attachmentID,
  );

  if (attachment === undefined) {
    return { kind: 'missing' };
  }

  const row = readLogRow(sql, getRowField(attachment, 'event_id', 'text'));

  if (row === null || row.key_id === null) {
    throw new Error(`attachment ${attachmentID} outlived its event's key`);
  }

  const dataKey = readDataKey(sql, keyRing, row.key_id);
  const sealed = getRowField(attachment, 'content', 'blob');
  const position = getRowField(attachment, 'position', 'integer');
  const context = buildSealContext(row.event_id, row.kind, { attachmentID, position });

  return { kind: 'present', bytes: unsealBytes(dataKey, sealed, context) };
}

function readDataKey(sql: Sql, keyRing: KeyRing, keyID: string): Uint8Array {
  const key = sql.get('SELECT wrapped FROM events_keys WHERE key_id = ?', keyID);

  if (key === undefined) {
    throw new Error(`data key ${keyID} is missing for an event that is not erased`);
  }

  return keyRing.unwrap(keyID, getRowField(key, 'wrapped', 'blob'));
}

function parseJsonObject(bytes: Uint8Array, what: string): JsonObject {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));

  if (!isJsonObject(parsed)) {
    throw new Error(`the ${what} is not a JSON object`);
  }

  return parsed;
}
