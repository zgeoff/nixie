import type { ReadTx } from '@heynixie/kernel';
import type { CallsScope } from '../types.ts';
import { readKey } from './read-key.ts';

export async function readHasKey(tx: Pick<ReadTx<CallsScope>, 'db'>): Promise<boolean> {
  const key = await readKey(tx);

  return key !== null;
}
