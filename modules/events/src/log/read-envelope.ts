import type { ReadTransaction } from '@heynixie/storage';
import type { Selectable } from 'kysely';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { unsealBytes } from '../crypto/seal-bytes.ts';
import type {
  AttachmentRead,
  EventEnvelope,
  EventsTables,
  JsonObject,
  KeyRing,
  PayloadRead,
  SubjectRef,
} from '../types.ts';
import { DamagedRecordError } from './damaged-record-error.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { isJsonObject } from './find-draft-issue.ts';
import { findRecordDamage } from './find-record-damage.ts';

export async function readEnvelope(
  tx: ReadTransaction,
  eventID: string,
): Promise<EventEnvelope | null> {
  const row = await readLogRow(tx, eventID);

  if (row === undefined) {
    return null;
  }

  return readEnvelopeOfRow(tx, row);
}

type LogRow = Selectable<EventsTables['events_log']>;

function readLogRow(tx: ReadTransaction, eventID: string): Promise<LogRow | undefined> {
  return EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .selectAll()
    .where('event_id', '=', eventID)
    .executeTakeFirst();
}

async function readEnvelopeOfRow(tx: ReadTransaction, row: LogRow): Promise<EventEnvelope> {
  const db = EVENTS_OWNER.toTables(tx);

  const references = await db
    .selectFrom('events_references')
    .select(['role', 'target_type', 'target_id'])
    .where('event_id', '=', row.event_id)
    .orderBy('position')
    .execute();

  const attachments = await db
    .selectFrom('events_attachments')
    .select(['attachment_id', 'size_bytes'])
    .where('event_id', '=', row.event_id)
    .orderBy('position')
    .execute();

  const shortID = await db
    .selectFrom('events_short_ids')
    .select('short_id')
    .where('subject_type', '=', row.subject_type)
    .where('subject_id', '=', row.subject_id)
    .executeTakeFirst();

  assertRecordIntact(row, attachments.length);

  return {
    eventID: row.event_id,
    seq: row.seq,
    atMs: row.at_ms,
    actorID: row.actor_id,
    kind: row.kind,
    subject: { type: row.subject_type, id: row.subject_id },
    shortID: shortID?.short_id ?? null,
    references: references.map((reference) => ({
      role: reference.role,
      target: { type: reference.target_type, id: reference.target_id },
    })),
    clear: openStoredPart(row.event_id, 'clear fields', () =>
      parseJsonObject(new TextEncoder().encode(row.clear)),
    ),
    origin: row.origin,
    payload:
      row.erased === 1 ? { kind: 'erased', erasedAtMs: row.erased_at_ms } : { kind: 'present' },
    attachments: attachments.map((attachment) => ({
      attachmentID: attachment.attachment_id,
      sizeBytes: attachment.size_bytes,
    })),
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

  const envelopes: EventEnvelope[] = [];

  for (const row of rows) {
    const envelope = await readEnvelopeOfRow(tx, row);

    envelopes.push(envelope);
  }

  return envelopes;
}

export async function readPayloadOf(
  tx: ReadTransaction,
  keyRing: KeyRing,
  eventID: string,
): Promise<PayloadRead> {
  const row = await readLogRow(tx, eventID);

  if (row === undefined) {
    return { kind: 'missing' };
  }

  const attachmentIDs = await readAttachmentIDs(tx, eventID);

  assertRecordIntact(row, attachmentIDs.length);

  if (row.erased === 1) {
    return { kind: 'erased', erasedAtMs: row.erased_at_ms };
  }

  const sealed = row.payload;

  if (row.key_id === null || sealed === null) {
    throw new DamagedRecordError(eventID, 'its payload is not sealed bytes');
  }

  const dataKey = await openDataKey(tx, keyRing, row.event_id, row.key_id);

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

async function readAttachmentIDs(tx: ReadTransaction, eventID: string): Promise<string[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_attachments')
    .select('attachment_id')
    .where('event_id', '=', eventID)
    .orderBy('position')
    .execute();

  return rows.map((row) => row.attachment_id);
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

  const row = await readLogRow(tx, attachment.event_id);

  if (row === undefined || row.key_id === null) {
    throw new Error(`attachment ${attachmentID} outlived its event's key`);
  }

  const attachmentIDs = await readAttachmentIDs(tx, row.event_id);

  assertRecordIntact(row, attachmentIDs.length);

  const dataKey = await openDataKey(tx, keyRing, row.event_id, row.key_id);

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
  const key = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_keys')
    .select('wrapped')
    .where('key_id', '=', keyID)
    .executeTakeFirst();

  if (key === undefined) {
    throw new DamagedRecordError(eventID, `its data key ${keyID} is missing`);
  }

  return () => keyRing.unwrap(keyID, key.wrapped);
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
