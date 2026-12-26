import type { ReadTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import type { LoopScope } from '../types.ts';

// The messages with no text left for each one that was forgotten since it was read. Ask in the
// transaction that keeps the words, since a forget erases only copies already kept.
export async function readCurrentWords<M extends ThreadMessage>(
  tx: ReadTx<LoopScope>,
  messages: readonly M[],
): Promise<readonly M[]> {
  const current: M[] = [];

  for (const message of messages) {
    const isErased = await tx.readIsErased(message.source);

    const words = isErased ? { ...message, text: null } : message;

    current.push(words);
  }

  return current;
}
