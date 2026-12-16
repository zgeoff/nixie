import type { Sql } from '@heynixie/storage';
import { buildSealContext } from '../crypto/build-seal-context.ts';
import { sealBytes } from '../crypto/seal-bytes.ts';
import type {
  AttachmentDraft,
  EventEnvelope,
  JsonObject,
  KeyRing,
  Ref,
  Reference,
} from '../types.ts';
import { readEnvelope } from './read-envelope.ts';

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
  readonly subject: Ref;
  readonly references: readonly Reference[];
  readonly open: JsonObject | null;
  readonly origin: 'native' | 'imported';
  readonly content: PresentContent | ErasedContent;
}

// Writes the row, its references, its wrapped key and its sealed attachments, and returns the envelope.
export function writeEventRecord(sql: Sql, keyRing: KeyRing, record: EventRecord): EventEnvelope {
  const content = record.content;

  if (content.kind === 'present') {
    writePresentEvent(sql, keyRing, record, content);
  } else {
    writeLogRow(sql, record, { keyID: null, sealedPayload: null, erasedAtMs: content.erasedAtMs });
  }

  record.references.forEach((reference, position) => {
    sql.run(
      'INSERT INTO events_references (event_id, position, role, target_type, target_id) VALUES (?, ?, ?, ?, ?)',
      record.eventID,
      position,
      reference.role,
      reference.target.type,
      reference.target.id,
    );
  });

  const envelope = readEnvelope(sql, record.eventID);

  if (envelope === null) {
    throw new Error(`event ${record.eventID} vanished after its write`);
  }

  return envelope;
}

const DATA_KEY_BYTES = 32;

function writePresentEvent(
  sql: Sql,
  keyRing: KeyRing,
  record: EventRecord,
  content: PresentContent,
): void {
  const keyID = content.keyID ?? crypto.randomUUID();
  const dataKey = crypto.getRandomValues(new Uint8Array(DATA_KEY_BYTES));

  const plain = new TextEncoder().encode(JSON.stringify(content.payload));

  const payloadContext = buildSealContext(record.eventID, record.kind, {
    attachmentIDs: content.attachments.map((attachment) => attachment.attachmentID),
  });

  sql.run(
    'INSERT INTO events_keys (key_id, wrapped) VALUES (?, ?)',
    keyID,
    keyRing.wrap(keyID, dataKey),
  );

  writeLogRow(sql, record, {
    keyID,
    sealedPayload: sealBytes(dataKey, plain, payloadContext),
    erasedAtMs: null,
  });

  content.attachments.forEach((attachment, position) => {
    const context = buildSealContext(record.eventID, record.kind, {
      attachmentID: attachment.attachmentID,
      position,
    });

    sql.run(
      'INSERT INTO events_attachments (attachment_id, event_id, position, size_bytes, content) VALUES (?, ?, ?, ?, ?)',
      attachment.attachmentID,
      record.eventID,
      position,
      attachment.bytes.byteLength,
      sealBytes(dataKey, attachment.bytes, context),
    );
  });
}

interface SealedParts {
  readonly keyID: string | null;
  readonly sealedPayload: Uint8Array | null;
  readonly erasedAtMs: number | null;
}

function writeLogRow(sql: Sql, record: EventRecord, parts: SealedParts): void {
  const open = record.open === null ? null : JSON.stringify(record.open);
  const erased = record.content.kind === 'erased' ? 1 : 0;
  const attachmentCount = record.content.kind === 'present' ? record.content.attachments.length : 0;

  sql.run(
    `INSERT INTO events_log (seq, event_id, at_ms, actor_id, kind, subject_type, subject_id, open, origin,
       key_id, payload, erased, erased_at_ms, attachment_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    record.seq,
    record.eventID,
    record.atMs,
    record.actorID,
    record.kind,
    record.subject.type,
    record.subject.id,
    open,
    record.origin,
    parts.keyID,
    parts.sealedPayload,
    erased,
    parts.erasedAtMs,
    attachmentCount,
  );
}
