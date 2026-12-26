import type { ReadTransaction } from '@heynixie/storage';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { unsealBytes } from '../crypto/seal-bytes.ts';
import type {
  AttachmentRead,
  EventEnvelope,
  JsonObject,
  KeyRing,
  PayloadRead,
  SubjectRef,
} from '../types.ts';
import { DamagedRecordError } from './damaged-record-error.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { isJsonObject } from './find-draft-issue.ts';
import { findRecordDamage } from './find-record-damage.ts';
import type { AttachmentRow } from './read-attachment-rows.ts';
import { readAttachmentRows } from './read-attachment-rows.ts';
import type { LogRow } from './read-log-rows.ts';
import { readLogRows } from './read-log-rows.ts';
import type { ReferenceRow } from './read-reference-rows.ts';
import { readReferenceRows } from './read-reference-rows.ts';
import { readShortIDs, toSubjectKey } from './read-short-ids.ts';
import { readWrappedKeys } from './read-wrapped-keys.ts';

export async function readEnvelope(
  tx: ReadTransaction,
  eventID: string,
): Promise<EventEnvelope | null> {
  const envelopes = await readEnvelopesByID(tx, [eventID]);

  return envelopes.get(eventID) ?? null;
}

// Each event's envelope, under its event ID. An ID the log doesn't hold has no entry, and one
// damaged record fails the whole read.
export async function readEnvelopesByID(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, EventEnvelope>> {
  const rows = await readLogRows(tx, eventIDs);
  const envelopes = await readEnvelopesOfRows(tx, [...rows.values()]);

  return new Map(envelopes.map((envelope) => [envelope.eventID, envelope]));
}

async function readEnvelopesOfRows(
  tx: ReadTransaction,
  rows: readonly LogRow[],
): Promise<EventEnvelope[]> {
  const eventIDs = rows.map((row) => row.event_id);

  const references = await readReferenceRows(tx, eventIDs);
  const attachments = await readAttachmentRows(tx, eventIDs);

  const shortIDs = await readShortIDs(
    tx,
    rows.map((row) => ({ type: row.subject_type, id: row.subject_id })),
  );

  return rows.map((row) =>
    openEnvelope(row, {
      references: references.get(row.event_id) ?? [],
      attachments: attachments.get(row.event_id) ?? [],
      shortID: shortIDs.get(toSubjectKey({ type: row.subject_type, id: row.subject_id })) ?? null,
    }),
  );
}

// What an erase stores in place of clear fields that no longer open. No append writes it, because
// clear fields are always an object.
export const LOST_CLEAR = 'null';

interface EnvelopeParts {
  readonly references: readonly ReferenceRow[];
  readonly attachments: readonly AttachmentRow[];
  readonly shortID: string | null;
}

// The one path that turns a row into an envelope. Throws a DamagedRecordError for a damaged record.
export function openEnvelope(row: LogRow, parts: EnvelopeParts): EventEnvelope {
  assertRecordIntact(row, parts.attachments.length);

  const isClearLost = row.erased === 1 && row.clear === LOST_CLEAR;

  return {
    eventID: row.event_id,
    seq: row.seq,
    atMs: row.at_ms,
    actorID: row.actor_id,
    kind: row.kind,
    subject: { type: row.subject_type, id: row.subject_id },
    shortID: parts.shortID,
    references: parts.references.map((reference) => ({
      role: reference.role,
      target: { type: reference.target_type, id: reference.target_id },
    })),
    clear: isClearLost
      ? {}
      : openStoredPart(row.event_id, 'clear fields', () =>
          parseJsonObject(new TextEncoder().encode(row.clear)),
        ),
    ...(isClearLost ? { isClearLost } : {}),
    origin: row.origin,
    payload:
      row.erased === 1
        ? { kind: 'erased', erasedAtMs: row.erased_at_ms, why: row.erased_why }
        : { kind: 'present' },
    attachments: parts.attachments.map((attachment) => ({
      attachmentID: attachment.attachment_id,
      sizeBytes: attachment.size_bytes,
    })),
  };
}

// Whether the row's clear fields open. Reads nothing else of the record.
export function isClearIntact(row: Pick<LogRow, 'clear'>): boolean {
  try {
    parseJsonObject(new TextEncoder().encode(row.clear));

    return true;
  } catch {
    return false;
  }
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

export interface EnvelopeQuery {
  readonly afterSeq: number;
  readonly limit: number;
  readonly subject: SubjectRef | null;
  readonly kinds: readonly string[] | null;
}

export async function readEnvelopes(
  tx: ReadTransaction,
  query: EnvelopeQuery,
): Promise<EventEnvelope[]> {
  if (query.kinds?.length === 0) {
    return [];
  }

  let select = EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .selectAll()
    .where('seq', '>', query.afterSeq);

  if (query.subject !== null) {
    select = select
      .where('subject_type', '=', query.subject.type)
      .where('subject_id', '=', query.subject.id);
  }

  if (query.kinds !== null) {
    select = select.where('kind', 'in', query.kinds);
  }

  const rows = await select.orderBy('seq').limit(query.limit).execute();

  return readEnvelopesOfRows(tx, rows);
}

// Throws a DamagedRecordError for a damaged record.
export async function readPayloadOf(
  tx: ReadTransaction,
  keyRing: KeyRing,
  eventID: string,
): Promise<PayloadRead> {
  const records = await readSealedRecords(tx, [eventID]);

  return openPayload(keyRing, records.get(eventID));
}

// One event's log row with what opening its payload needs.
export interface SealedRecord {
  readonly row: LogRow;

  // In position order, as the payload's seal names them.
  readonly attachmentIDs: readonly string[];

  // Undefined when the event has no key, or when the log lost it.
  readonly wrappedKey: Uint8Array | undefined;
}

// Each event's sealed record, under its event ID. An ID the log doesn't hold has no entry.
export async function readSealedRecords(
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, SealedRecord>> {
  const rows = await readLogRows(tx, eventIDs);
  const attachments = await readAttachmentRows(tx, [...rows.keys()]);

  const wrappedKeys = await readWrappedKeys(
    tx,
    [...rows.values()].flatMap((row) => (row.key_id === null ? [] : [row.key_id])),
  );

  return new Map(
    [...rows].map(([eventID, row]) => [
      eventID,
      {
        row,
        attachmentIDs: (attachments.get(eventID) ?? []).map(
          (attachment) => attachment.attachment_id,
        ),
        wrappedKey: row.key_id === null ? undefined : wrappedKeys.get(row.key_id),
      },
    ]),
  );
}

// The one path that unseals a payload. Throws a DamagedRecordError for a damaged record.
export function openPayload(keyRing: KeyRing, record: SealedRecord | undefined): PayloadRead {
  if (record === undefined) {
    return { kind: 'missing' };
  }

  const row = record.row;
  const attachmentIDs = record.attachmentIDs;

  assertRecordIntact(row, attachmentIDs.length);

  if (row.erased === 1) {
    return { kind: 'erased', erasedAtMs: row.erased_at_ms, why: row.erased_why };
  }

  const sealed = row.payload;

  if (row.key_id === null || sealed === null) {
    throw new DamagedRecordError(row.event_id, 'its payload is not sealed bytes');
  }

  const dataKey = makeKeyUnwrap(keyRing, row.event_id, row.key_id, record.wrappedKey);

  const payload = openStoredPart(row.event_id, 'payload', () => {
    const plain = unsealBytes(
      dataKey(),
      sealed,
      buildSealContext(row.event_id, row.kind, { attachmentIDs }),
    );

    return parseJsonObject(plain);
  });

  return { kind: 'present', payload };
}

export async function readAttachmentOf(
  tx: ReadTransaction,
  keyRing: KeyRing,
  attachmentID: string,
): Promise<AttachmentRead> {
  const attachment = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_attachments')
    .select(['event_id', 'position', 'content'])
    .where('attachment_id', '=', attachmentID)
    .executeTakeFirst();

  if (attachment === undefined) {
    return { kind: 'missing' };
  }

  const records = await readSealedRecords(tx, [attachment.event_id]);

  const record = records.get(attachment.event_id);

  if (record === undefined || record.row.key_id === null) {
    throw new Error(`attachment ${attachmentID} outlived its event's key`);
  }

  const row = record.row;

  assertRecordIntact(row, record.attachmentIDs.length);

  const dataKey = makeKeyUnwrap(keyRing, row.event_id, record.row.key_id, record.wrappedKey);

  const context = buildSealContext(row.event_id, row.kind, {
    attachmentID,
    position: attachment.position,
  });

  const bytes = openStoredPart(row.event_id, `attachment ${attachmentID}`, () =>
    unsealBytes(dataKey(), attachment.content, context),
  );

  return { kind: 'present', bytes };
}

// Reads the wrapped data key of a present event, and returns the unwrap to run inside the caller's
// own damage check, so an unwrap failure names the part being opened.
export async function openDataKey(
  tx: ReadTransaction,
  keyRing: KeyRing,
  eventID: string,
  keyID: string,
): Promise<() => Uint8Array> {
  const wrappedKeys = await readWrappedKeys(tx, [keyID]);

  return makeKeyUnwrap(keyRing, eventID, keyID, wrappedKeys.get(keyID));
}

function makeKeyUnwrap(
  keyRing: KeyRing,
  eventID: string,
  keyID: string,
  wrapped: Uint8Array | undefined,
): () => Uint8Array {
  if (wrapped === undefined) {
    throw new DamagedRecordError(eventID, `its data key ${keyID} is missing`);
  }

  return () => keyRing.unwrap(keyID, wrapped);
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
