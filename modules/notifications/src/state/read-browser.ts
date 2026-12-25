import type { ReadTx } from '@heynixie/kernel';
import type { BrowserRow, NotificationsScope } from '../types.ts';

// The browser that is on, or null.
export async function readBrowser(
  tx: ReadTx<NotificationsScope>,
  key: 'browser_id' | 'session_id',
  id: string,
): Promise<BrowserRow | null> {
  const row = await tx.db
    .selectFrom('notifications_browsers')
    .selectAll()
    .where(key, '=', id)
    .executeTakeFirst();

  return row ?? null;
}
