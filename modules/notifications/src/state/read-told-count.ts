import type { ReadTx } from '@heynixie/kernel';
import type { NotificationsScope } from '../types.ts';

// The last count that a browser got, from a notice before the given one when there is one. 0 when none
// got any, so your phone shows nothing that waits.
export async function readToldCount(
  tx: ReadTx<NotificationsScope>,
  beforeSeq: number | null = null,
): Promise<number> {
  const told = await tx.db
    .selectFrom('notifications_notices')
    .select('told_count')
    .where('told_count', 'is not', null)
    .$if(beforeSeq !== null, (query) => query.where('seq', '<', beforeSeq))
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return told?.told_count ?? 0;
}
