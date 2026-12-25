import type { ReadTx } from '@heynixie/kernel';
import type { NoticeRow, NotificationsScope } from '../types.ts';

export async function readNotice(
  tx: ReadTx<NotificationsScope>,
  noticeID: string,
): Promise<NoticeRow | null> {
  const row = await tx.db
    .selectFrom('notifications_notices')
    .selectAll()
    .where('notice_id', '=', noticeID)
    .executeTakeFirst();

  return row ?? null;
}
