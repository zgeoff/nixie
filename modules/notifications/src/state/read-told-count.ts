import type { ReadTx } from '@heynixie/kernel';
import type { NotificationsScope } from '../types.ts';

export interface ToldCount {
  readonly toldCount: number;

  // Whether every browser that got it shows this count.
  readonly isToldSure: boolean;
}

// The last count that a browser got, from a notice before the given one when there is one. 0 when none
// got any, so your phone shows no count.
export async function readToldCount(
  tx: ReadTx<NotificationsScope>,
  beforeSeq: number | null = null,
): Promise<ToldCount> {
  const told = await tx.db
    .selectFrom('notifications_notices')
    .select(['told_count', 'is_told_sure'])
    .where('told_count', 'is not', null)
    .$if(beforeSeq !== null, (query) => query.where('seq', '<', beforeSeq))
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return { toldCount: told?.told_count ?? 0, isToldSure: told?.is_told_sure !== 0 };
}
