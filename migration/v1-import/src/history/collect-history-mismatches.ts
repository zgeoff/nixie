import type { AttachmentRead, EventEnvelope, PayloadRead } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '../extension/types.ts';

// One imported event as the staged store reads it back.
export interface ReadBack {
  readonly envelope: EventEnvelope | null;
  readonly payload: PayloadRead;
  readonly attachments: readonly AttachmentRead[];
}

// Compares each record the import wrote with what the store read back, field by field.
export function collectHistoryMismatches(
  checks: readonly { readonly record: ImportRecord; readonly read: ReadBack }[],
  erasedByImporters: ReadonlySet<number> = new Set(),
): Mismatch[] {
  return checks.flatMap((check) =>
    collectRecordMismatches(
      check.record,
      check.read,
      check.record.seq !== undefined && erasedByImporters.has(check.record.seq),
    ),
  );
}

function collectRecordMismatches(
  record: ImportRecord,
  read: ReadBack,
  isErasedByImporter: boolean,
): Mismatch[] {
  const what = `event ${record.eventID} (v1 sequence ${String(record.seq)})`;
  const envelope = read.envelope;

  if (envelope === null) {
    return [{ what, detail: 'missing from the staged store' }];
  }

  const fields: readonly (readonly [string, unknown, unknown])[] = [
    ['seq', record.seq, envelope.seq],
    ['atMs', record.atMs, envelope.atMs],
    ['actorID', record.actorID, envelope.actorID],
    ['kind', record.kind, envelope.kind],
    ['subject', record.subject, envelope.subject],
    ['references', record.references ?? [], envelope.references],
    ['shortID', record.shortID ?? null, envelope.shortID],
    ['clear', record.clear ?? null, envelope.clear],
    ['origin', 'imported', envelope.origin],
  ];

  const mismatches: Mismatch[] = fields
    .filter(([, expected, actual]) => !Bun.deepEquals(expected, actual, true))
    .map(([field]) => ({ what, detail: `${field} differs` }));

  if (record.content.kind === 'erased') {
    if (read.payload.kind !== 'erased' || read.payload.erasedAtMs !== record.content.erasedAtMs) {
      mismatches.push({ what, detail: 'should read as erased at the source erasure time' });
    }

    if (read.attachments.length > 0 || envelope.attachments.length > 0) {
      mismatches.push({ what, detail: 'an erased event keeps attachments' });
    }

    return mismatches;
  }

  // A feature importer erased this readable record, as v2's forget would have; it must stay erased.
  if (isErasedByImporter) {
    if (read.payload.kind !== 'erased') {
      mismatches.push({ what, detail: 'an importer reported it erased, but it is not' });
    }

    if (read.attachments.some((got) => got.kind === 'present')) {
      mismatches.push({ what, detail: 'an erased event keeps attachments' });
    }

    return mismatches;
  }

  if (
    read.payload.kind !== 'present' ||
    !Bun.deepEquals(read.payload.payload, record.content.payload, true)
  ) {
    mismatches.push({ what, detail: 'payload differs from the opened v1 content' });
  }

  const attachments = record.content.attachments ?? [];
  const storedIDs = envelope.attachments.map((attachment) => attachment.attachmentID);
  const expectedIDs = attachments.map((attachment) => attachment.attachmentID);

  if (read.attachments.length !== attachments.length || !Bun.deepEquals(storedIDs, expectedIDs)) {
    mismatches.push({ what, detail: 'the stored attachment list differs from the source' });
  }

  attachments.forEach((attachment, index) => {
    const got = read.attachments[index];

    if (got?.kind !== 'present' || !Bun.deepEquals(got.bytes, attachment.bytes, true)) {
      mismatches.push({ what, detail: `attachment ${attachment.attachmentID} differs` });
    }
  });

  return mismatches;
}
