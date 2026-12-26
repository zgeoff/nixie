import type { ReadTx } from '@heynixie/kernel';
import type { RecordingsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';

export async function readHasKey(tx: Pick<ReadTx<RecordingsScope>, 'db'>): Promise<boolean> {
  const connection = await readConnection(tx);

  return connection !== null;
}
