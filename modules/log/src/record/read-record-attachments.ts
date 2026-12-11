import type { Log, LogTables, RecordAttachments } from '../types';
import type { SealedAttachment } from './decode-attachment';
import { decodeAttachment } from './decode-attachment';
import { readRecordKeys } from './read-record-keys';

export interface AttachmentRead {
  // reads and opens only the attachments at these positions of each record, in position order, so
  // a caller that shows some of a record's attachments decrypts none of the rest
  readonly positions?: readonly number[];
}

export async function readRecordAttachments(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequences: readonly number[],
  read: AttachmentRead = {},
): Promise<ReadonlyMap<number, RecordAttachments>> {
  if (sequences.length === 0 || read.positions?.length === 0) {
    return new Map();
  }

  const db = log.writer.db.$extendTables<LogTables>();

  const rows = await db
    .selectFrom('record_attachments')
    .innerJoin('records', 'records.sequence', 'record_attachments.sequence')
    .select([
      'record_attachments.sequence',
      'record_attachments.position',
      'record_attachments.sealed',
      'records.key_id',
    ])
    .where('record_attachments.sequence', 'in', sequences)
    .$if(read.positions !== undefined, (query) =>
      query.where('record_attachments.position', 'in', read.positions ?? []),
    )
    .orderBy('record_attachments.sequence')
    .orderBy('record_attachments.position')
    .execute();

  const keys = await readRecordKeys(log, [
    ...new Set(rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id]))),
  ]);

  const entries = await Promise.all(
    sequences.map(async (sequence) => {
      const sealed = rows.filter((row) => row.sequence === sequence);

      return [sequence, await decodeRecordAttachments(sealed, keys)] as const;
    }),
  );

  return new Map(entries);
}

interface StoredAttachment extends SealedAttachment {
  readonly key_id: string | null;
}

async function decodeRecordAttachments(
  sealed: readonly StoredAttachment[],
  keys: ReadonlyMap<string, CryptoKey | null>,
): Promise<RecordAttachments> {
  const keyID = sealed[0]?.key_id;

  if (keyID === undefined || keyID === null) {
    return { status: 'none' };
  }

  const key = keys.get(keyID);

  if (key === undefined) {
    return { status: 'shredded' };
  }

  if (key === null) {
    return { status: 'unreadable' };
  }

  try {
    const attachments = await Promise.all(
      sealed.map((attachment) => decodeAttachment(key, keyID, attachment)),
    );

    return { status: 'readable', attachments };
  } catch {
    return { status: 'unreadable' };
  }
}
