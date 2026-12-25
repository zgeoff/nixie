import type { ReadTx } from '@heynixie/kernel';
import type { CallsScope } from '../types.ts';

export interface KeptKey {
  readonly subjectID: string;
  readonly ref: string;

  // The action that brought it.
  readonly actionID: string;
}

// The key of the speech service, or null while the user pasted none.
export async function readKey(tx: Pick<ReadTx<CallsScope>, 'db'>): Promise<KeptKey | null> {
  const row = await tx.db.selectFrom('calls_speech').selectAll().executeTakeFirst();

  return row === undefined
    ? null
    : { subjectID: row.subject_id, ref: row.key_ref, actionID: row.action_id };
}
