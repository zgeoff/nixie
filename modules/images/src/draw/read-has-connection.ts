import type { ReadTx } from '@heynixie/kernel';
import type { ImageProvider, ImagesScope } from '../types.ts';
import { readConnected } from './read-connected.ts';

export async function readHasConnection(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  providers: readonly ImageProvider[],
): Promise<boolean> {
  const connected = await readConnected(tx, providers);

  return connected.size > 0;
}
