import type { ReadTx } from '@heynixie/kernel';
import type { MemoryScope } from '../types.ts';

// The place in the log of the last change that could be news, so it stands still while only reads run.
export async function readNewsSeq(tx: ReadTx<MemoryScope>): Promise<number> {
  const last = await tx.db
    .selectFrom('memory_changes')
    .select((eb) => eb.fn.max('seq').as('seq'))
    .executeTakeFirst();

  const lastForgetSeq = await tx.readLastForgetSeq();

  return Math.max(last?.seq ?? 0, lastForgetSeq);
}
