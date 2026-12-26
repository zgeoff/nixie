import type { ReadTx } from '@heynixie/kernel';
import type { CallsScope } from '../types.ts';
import type { Given } from './types.ts';

// Whether a forget took something that a model was given. Only a new speech session is rid of it, and
// only a new summary.
export async function readWasGiven(
  tx: Pick<ReadTx<CallsScope>, 'readIsErased' | 'readPayloads'>,
  given: Pick<Given, 'messageIDs' | 'toolUseIDs' | 'forgetSeq'>,
): Promise<boolean> {
  const results = await tx.readPayloads([...given.toolUseIDs]);

  if ([...results.values()].some((result) => result.kind === 'erased')) {
    return true;
  }

  for (const id of given.messageIDs) {
    const isErased = await tx.readIsErased({ type: 'threads.message', id }, given.forgetSeq);

    if (isErased) {
      return true;
    }
  }

  return false;
}
