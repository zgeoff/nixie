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
import { DamagedRecordError } from './damaged-record-error.ts';
import { isJsonObject } from './find-draft-issue.ts';
import { findRecordDamage } from './find-record-damage.ts';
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
  attachment_count: number;
}

const LOG_COLUMNS =
  'seq, event_id, at_ms, actor_id, kind, subject_type, subject_id, open, origin, key_id, payload, erased, erased_at_ms, attachment_count';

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
    attachment_count: getRowField(row, 'attachment_count', 'integer'),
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

  assertRecordIntact(row, attachments.length);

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
    open: readOpenPart(row),
    origin: row.origin,
    payload,
    attachments,
  };
}

function assertRecordIntact(row: LogRow, attachmentsLeft: number): void {
  const damage = findRecordDamage({
    erased: row.erased === 1,
    hasKey: row.key_id !== null,
    hasPayload: row.payload !== null,
    attachmentCount: row.attachment_count,
    attachmentsLeft,
  });

  if (damage !== undefined) {
    throw new DamagedRecordError(row.event_id, damage);
  }
}

function readOpenPart(row: LogRow): JsonObject | null {
  if (row.open === null) {
    return null;
  }

  const text = row.open;

  return openStoredPart(row.event_id, 'open part', () =>
    parseJsonObject(new TextEncoder().encode(text)),
  );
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

  assertRecordIntact(row, attachmentIDs.length);

  if (row.erased === 1) {
    return { kind: 'erased', erasedAtMs: row.erased_at_ms };
  }

  if (row.key_id === null || !(row.payload instanceof Uint8Array)) {
    throw new DamagedRecordError(eventID, 'its payload is not sealed bytes');
  }

  const wrapped = readWrappedKey(sql, row.event_id, row.key_id);
  const sealed = row.payload;

  const payload = openStoredPart(row.event_id, 'payload', () => {
    const dataKey = keyRing.unwrap(wrapped.keyID, wrapped.bytes);

    const plain = unsealBytes(
      dataKey,
      sealed,
      buildSealContext(row.event_id, row.kind, { attachmentIDs }),
    );

    return parseJsonObject(plain);
  });

  return { kind: 'present', payload };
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

  const attachmentsLeft = sql.all(
    'SELECT attachment_id FROM events_attachments WHERE event_id = ?',
    row.event_id,
  ).length;

  assertRecordIntact(row, attachmentsLeft);

  const wrapped = readWrappedKey(sql, row.event_id, row.key_id);
  const sealed = findRowField(attachment, 'content', 'blob');
  const position = getRowField(attachment, 'position', 'integer');
  const context = buildSealContext(row.event_id, row.kind, { attachmentID, position });

  const bytes = openStoredPart(row.event_id, `attachment ${attachmentID}`, () => {
    if (sealed === null) {
      throw new Error('it is not sealed bytes');
    }

    return unsealBytes(keyRing.unwrap(wrapped.keyID, wrapped.bytes), sealed, context);
  });

  return { kind: 'present', bytes };
}

function readWrappedKey(
  sql: Sql,
  eventID: string,
  keyID: string,
): { readonly keyID: string; readonly bytes: Uint8Array } {
  const key = sql.get('SELECT wrapped FROM events_keys WHERE key_id = ?', keyID);
  const bytes = key === undefined ? null : findRowField(key, 'wrapped', 'blob');

  if (bytes === null) {
    throw new DamagedRecordError(eventID, `its data key ${keyID} is missing or not bytes`);
  }

  return { keyID, bytes };
}

// Runs only steps that touch no store, such as a key unwrap, an unseal or a parse, so every error
// here means damaged or foreign bytes. Store errors happen outside and keep their own type.
function openStoredPart<T>(eventID: string, part: string, open: () => T): T {
  try {
    return open();
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);

    throw new DamagedRecordError(eventID, `its ${part} could not be opened: ${cause}`);
  }
}

function parseJsonObject(bytes: Uint8Array): JsonObject {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));

  if (!isJsonObject(parsed)) {
    throw new Error('it is not a JSON object');
  }

  return parsed;
}
