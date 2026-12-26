import type { WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { createContentKey } from '../crypto/create-content-key.ts';
import { sealBytes } from '../crypto/seal-bytes.ts';
import type {
  AttachmentDraft,
  EventEnvelope,
  IDSource,
  JsonObject,
  KeyRing,
  Reference,
  SubjectRef,
} from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { openEnvelope, readEnvelope } from './read-envelope.ts';
import type { LogRow } from './read-log-rows.ts';
import { readShortIDs, toSubjectKey } from './read-short-ids.ts';
import { writeShortID } from './write-short-id.ts';

interface PresentContent {
  readonly kind: 'present';
  readonly payload: JsonObject;
  readonly attachments: readonly AttachmentDraft[];
  readonly keyID: string | null;
}

interface ErasedContent {
  readonly kind: 'erased';
  readonly erasedAtMs: number | null;
}

// What one log row holds before it is written. Native appends and imports both write through it.
export interface EventRecord {
  readonly eventID: string;
  readonly seq: number | null;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly Reference[];
  readonly clear: JsonObject;
  readonly origin: 'native' | 'imported';
  readonly content: PresentContent | ErasedContent;
}

export interface RecordWriter {
  readonly keyRing: KeyRing;
  readonly ids: IDSource;
}

// Writes the row, its short ID, its references, its wrapped key and its sealed attachments, and
// returns the envelope.
export async function writeEventRecord(
  tx: WriteTransaction,
  writer: RecordWriter,
  record: EventRecord,
): Promise<EventEnvelope> {
  const content = record.content;

  const row = await (content.kind === 'present'
    ? writePresentEvent(tx, writer, record, content)
    : writeLogRow(tx, record, {
        keyID: null,
        sealedPayload: null,
        erasedAtMs: content.erasedAtMs,
      }));

  if (record.shortID !== null) {
    await writeShortID(tx, record.subject, record.shortID);
  }

  const db = EVENTS_OWNER.toTables(tx);

  const references = record.references.map((reference) => ({
    event_id: record.eventID,
    role: reference.role,
    target_type: reference.target.type,
    target_id: reference.target.id,
  }));

  for (const [position, reference] of references.entries()) {
    await db
      .insertInto('events_references')
      .values({ ...reference, position })
      .execute();
  }

  const attachments =
    content.kind === 'present'
      ? content.attachments.map((attachment) => ({
          event_id: record.eventID,
          attachment_id: attachment.attachmentID,
          size_bytes: attachment.bytes.byteLength,
        }))
      : [];

  if (!isStoredAsGiven(record)) {
    const envelope = await readEnvelope(tx, record.eventID);

    invariant(envelope !== null, `event ${record.eventID} vanished after its write`);

    return envelope;
  }

  const shortID = await readRecordShortID(tx, record);

  return openEnvelope(row, { references, attachments, shortID });
}

async function writePresentEvent(
  tx: WriteTransaction,
  writer: RecordWriter,
  record: EventRecord,
  content: PresentContent,
): Promise<LogRow> {
  const db = EVENTS_OWNER.toTables(tx);
  const keyID = content.keyID ?? writer.ids.uuid();
  const dataKey = createContentKey();

  const plain = new TextEncoder().encode(JSON.stringify(content.payload));

  const payloadContext = buildSealContext(record.eventID, record.kind, {
    attachmentIDs: content.attachments.map((attachment) => attachment.attachmentID),
  });

  const row = await writeLogRow(tx, record, {
    keyID,
    sealedPayload: sealBytes(dataKey, plain, payloadContext),
    erasedAtMs: null,
  });

  await db
    .insertInto('events_keys')
    .values({ key_id: keyID, wrapped: writer.keyRing.wrap(keyID, dataKey) })
    .execute();

  for (const [position, attachment] of content.attachments.entries()) {
    const context = buildSealContext(record.eventID, record.kind, {
      attachmentID: attachment.attachmentID,
      position,
    });

    await db
      .insertInto('events_attachments')
      .values({
        attachment_id: attachment.attachmentID,
        event_id: record.eventID,
        position,
        size_bytes: attachment.bytes.byteLength,
        content: sealBytes(dataKey, attachment.bytes, context),
      })
      .execute();
  }

  return row;
}

interface SealedParts {
  readonly keyID: string | null;
  readonly sealedPayload: Uint8Array | null;
  readonly erasedAtMs: number | null;
}

async function writeLogRow(
  tx: WriteTransaction,
  record: EventRecord,
  parts: SealedParts,
): Promise<LogRow> {
  const isErased = record.content.kind === 'erased';
  const attachmentCount = record.content.kind === 'present' ? record.content.attachments.length : 0;

  const values: Omit<LogRow, 'seq'> = {
    event_id: record.eventID,
    at_ms: record.atMs,
    actor_id: record.actorID,
    kind: record.kind,
    subject_type: record.subject.type,
    subject_id: record.subject.id,
    clear: JSON.stringify(record.clear),
    origin: record.origin,
    key_id: parts.keyID,
    payload: parts.sealedPayload,
    erased: isErased ? 1 : 0,
    erased_at_ms: parts.erasedAtMs,
    erased_why: null,
    attachment_count: attachmentCount,
  };

  const inserted = await EVENTS_OWNER.toTables(tx)
    .insertInto('events_log')
    .values({ ...values, ...(record.seq === null ? {} : { seq: record.seq }) })
    .returning('seq')
    .executeTakeFirstOrThrow();

  return { ...values, seq: inserted.seq };
}

// SQLite replaces half of a surrogate pair in text, and stores -0 as 0, so a record that holds
// either comes back with other values.
function isStoredAsGiven(record: EventRecord): boolean {
  const attachments = record.content.kind === 'present' ? record.content.attachments : [];
  const erasedAtMs = record.content.kind === 'erased' ? record.content.erasedAtMs : null;

  const texts = [
    record.eventID,
    record.actorID,
    record.kind,
    record.subject.type,
    record.subject.id,
    record.shortID ?? '',
    ...record.references.flatMap((reference) => [
      reference.role,
      reference.target.type,
      reference.target.id,
    ]),
    ...attachments.map((attachment) => attachment.attachmentID),
  ];

  return (
    texts.every((text) => text.isWellFormed()) &&
    !Object.is(record.atMs, -0) &&
    !Object.is(erasedAtMs, -0)
  );
}

async function readRecordShortID(
  tx: WriteTransaction,
  record: EventRecord,
): Promise<string | null> {
  if (record.shortID !== null) {
    return record.shortID;
  }

  const shortIDs = await readShortIDs(tx, [record.subject]);

  return shortIDs.get(toSubjectKey(record.subject)) ?? null;
}
