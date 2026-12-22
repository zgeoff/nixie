import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';

// Whether any of the sources was forgotten after the seq, which the caller took before the words were
// read. One forgotten earlier gave no words. Ask in the transaction that keeps the words, since a forget
// erases only copies already kept.
export async function readHasForgotten(
  tx: ReadTx<LoopScope>,
  sources: readonly SubjectRef[],
  afterSeq: number,
): Promise<boolean> {
  const erased = await Promise.all(sources.map((source) => tx.readIsErased(source, afterSeq)));

  return erased.includes(true);
}
