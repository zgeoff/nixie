import type { ReadTx } from '@heynixie/kernel';
import type { ImageProvider, ImagesScope } from '../types.ts';
import { readConnected } from './read-connected.ts';

// Whether nixie holds the key of any provider, so it has something to draw with.
export function makeReadHasConnection(
  providers: readonly ImageProvider[],
): (tx: Pick<ReadTx<ImagesScope>, 'db'>) => Promise<boolean> {
  return async (tx) => {
    const connected = await readConnected(tx, providers);

    return connected.size > 0;
  };
}
