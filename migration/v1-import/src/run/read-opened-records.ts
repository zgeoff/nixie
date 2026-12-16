import type { OpenedRecord } from '../history/build-history-imports.ts';
import { isJsonObject } from '../history/build-history-imports.ts';
import type { KeyState } from '../history/collect-key-states.ts';
import type { SealedOpener } from '../source/create-sealed-opener.ts';
import { pickJsonValueIssue } from '../source/pick-json-value-issue.ts';
import type { V1Snapshot } from '../source/read-v1-snapshot.ts';
import type { V1Attachment } from '../types.ts';

export interface OpenedRecords {
  readonly records: ReadonlyMap<number, OpenedRecord>;
  readonly unreadable: readonly number[];

  // Records whose content opens with its key but is not a JSON object.
  readonly malformed: readonly number[];

  // Records whose key is present, so the import tried to open them.
  readonly attempted: number;
}

// Opens the sealed content and attachments of every record whose key is still in the key store.
export async function readOpenedRecords(
  snapshot: V1Snapshot,
  keyStates: ReadonlyMap<number, KeyState>,
  opener: SealedOpener,
): Promise<OpenedRecords> {
  const attachmentsBySequence = new Map<number, V1Attachment[]>();

  for (const attachment of snapshot.attachments) {
    const earlier = attachmentsBySequence.get(attachment.sequence) ?? [];

    attachmentsBySequence.set(attachment.sequence, [...earlier, attachment]);
  }

  const records = new Map<number, OpenedRecord>();

  const unreadable: number[] = [];
  const malformed: number[] = [];
  let attempted = 0;

  for (const record of snapshot.records) {
    const wrapped = record.keyID === null ? undefined : snapshot.wrappedKeys.get(record.keyID);

    if (
      record.keyID === null ||
      wrapped === undefined ||
      keyStates.get(record.sequence)?.kind !== 'present'
    ) {
      continue;
    }

    attempted += 1;

    const sealed = {
      keyID: record.keyID,
      wrapped,
      content: record.sealed,
      attachments: attachmentsBySequence.get(record.sequence) ?? [],
    };

    const opened = await readOpenedRecord(sealed, opener);

    if (opened === 'unreadable') {
      unreadable.push(record.sequence);
    } else if (opened === 'malformed') {
      malformed.push(record.sequence);
    } else {
      records.set(record.sequence, opened);
    }
  }

  return { records, unreadable, malformed, attempted };
}

interface SealedRecord {
  readonly keyID: string;
  readonly wrapped: Uint8Array;
  readonly content: Uint8Array | null;
  readonly attachments: readonly V1Attachment[];
}

async function readOpenedRecord(
  sealed: SealedRecord,
  opener: SealedOpener,
): Promise<OpenedRecord | 'unreadable' | 'malformed'> {
  let fields: OpenedRecord['fields'] = null;

  if (sealed.content !== null) {
    const content = await opener.open(sealed.keyID, sealed.wrapped, sealed.content, sealed.keyID);

    if (content.kind === 'unreadable') {
      return 'unreadable';
    }

    const parsed = parseSealedFields(content.bytes);

    if (!isJsonObject(parsed) || pickJsonValueIssue(parsed) !== null) {
      return 'malformed';
    }

    fields = parsed;
  }

  const attachments: Uint8Array[] = [];

  for (const attachment of sealed.attachments) {
    const additionalData = `${sealed.keyID}#${String(attachment.position)}`;

    const bytes = await opener.open(
      sealed.keyID,
      sealed.wrapped,
      attachment.sealed,
      additionalData,
    );

    if (bytes.kind === 'unreadable') {
      return 'unreadable';
    }

    attachments.push(bytes.bytes);
  }

  return { fields, attachments };
}

// Invalid UTF-8 or JSON reads as malformed. The error is dropped, because its message can quote the
// decrypted text.
function parseSealedFields(bytes: Uint8Array): unknown {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

    return parsed;
  } catch {
    return null;
  }
}
