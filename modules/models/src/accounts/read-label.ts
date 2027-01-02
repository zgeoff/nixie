import type { ReadTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import type { AccountRow } from './types.ts';

export async function readLabel(tx: Pick<ReadTx<ModelsScope>, 'readPayload'>, account: AccountRow) {
  const words = await tx.readPayload(account.label_event_id);

  return words.kind === 'present' && typeof words.payload['label'] === 'string'
    ? words.payload['label']
    : account.connection_id;
}
