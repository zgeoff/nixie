import type { ReadTx } from '@heynixie/kernel';
import type { NotificationsScope } from '../types.ts';

// Keep every attempt, including those for older notices, and the last alert flag as stored.
export async function readDeliveryState(db: ReadTx<NotificationsScope>['db']) {
  const pushes = await db
    .selectFrom('notifications_pushes')
    .select('state')
    .orderBy('notice_seq')
    .orderBy('browser_id')
    .execute();

  const notice = await db
    .selectFrom('notifications_notices')
    .select('is_alert_held')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return { pushes, isAlertHeld: notice?.is_alert_held === 1 };
}
