import type { ErasableFields, Log, LogTables } from '@heynixie/log/records';
import { decodeErasable, readRecordKeys } from '@heynixie/log/records';

export interface RecordStatusRange {
  // the sequence to read after, exclusive; 0 reads from the start
  readonly afterSequence: number;

  // at most this many records; keep it near 500, as each page's keys go in one query
  readonly limit: number;
}

export interface RecordStatus {
  readonly sequence: number;
  readonly kind: string;
  readonly status: ErasableFields['status'];
}

// A page of the log, oldest first: each record's kind and whether its sealed text opens, as v1's
// reader would say. It opens only the sealed text, so a record whose decision or payload needs a
// codec this host never loaded reads like any other.
export async function readRecordStatuses(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  range: RecordStatusRange,
): Promise<readonly RecordStatus[]> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'kind', 'key_id', 'sealed'])
    .where('sequence', '>', range.afterSequence)
    .orderBy('sequence')
    .limit(range.limit)
    .execute();

  const keys = await readRecordKeys(
    log,
    rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id])),
  );

  return Promise.all(
    rows.map(async (row) => ({
      sequence: row.sequence,
      kind: row.kind,
      status: await readStatus(row.key_id, row.sealed, keys),
    })),
  );
}

async function readStatus(
  keyID: string | null,
  sealed: Uint8Array<ArrayBuffer> | null,
  keys: ReadonlyMap<string, CryptoKey | null>,
): Promise<ErasableFields['status']> {
  if (keyID === null || sealed === null) {
    return 'none';
  }

  const key = keys.get(keyID);

  if (key === undefined) {
    return 'shredded';
  }

  if (key === null) {
    return 'unreadable';
  }

  try {
    await decodeErasable(key, keyID, sealed);

    return 'readable';
  } catch {
    return 'unreadable';
  }
}
