import type { ReadTx } from '@heynixie/kernel';
import type { CallParts, CallsScope } from '../types.ts';
import type { Given } from './types.ts';

// The most forgotten messages looked through, the newest first.
const MOST_FORGOTTEN = 500;

// Whether a forget took something that the speech session was given, so only a new session is rid of it.
export async function readWasGiven(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'threads'>,
  threadID: string,
  given: Given,
): Promise<boolean> {
  if (given.isUntraced) {
    return true;
  }

  for (const source of given.sources) {
    const isErased = await tx.readIsErased(source, given.forgetSeq);

    if (isErased) {
      return true;
    }
  }

  const forgotten = await parts.threads.readRecord(tx.wired, threadID, {
    isForgotten: true,
    isNewest: true,
    limit: MOST_FORGOTTEN,
  });

  return forgotten.some((message) => given.messageIDs.has(message.id));
}
