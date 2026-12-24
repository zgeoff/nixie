import type { ReadTx } from '@heynixie/kernel';
import type { KeysRow, NotificationsScope } from '../types.ts';

// The one key pair that nixie signs its pushes with, or null before the worker's first round.
export async function readKeys(tx: ReadTx<NotificationsScope>): Promise<KeysRow | null> {
  const row = await tx.db.selectFrom('notifications_keys').selectAll().executeTakeFirst();

  return row ?? null;
}
