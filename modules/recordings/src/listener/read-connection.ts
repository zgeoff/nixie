import type { ReadTx } from '@heynixie/kernel';
import type { RecordingsScope } from '../types.ts';

export interface Connection {
  readonly subjectID: string;
  readonly keyRef: string;
}

// The key that nixie listens with, or null while the user pasted none.
export async function readConnection(
  tx: Pick<ReadTx<RecordingsScope>, 'db'>,
): Promise<Connection | null> {
  const row = await tx.db
    .selectFrom('recordings_listener')
    .select(['subject_id', 'key_ref'])
    .executeTakeFirst();

  return row === undefined ? null : { subjectID: row.subject_id, keyRef: row.key_ref };
}
