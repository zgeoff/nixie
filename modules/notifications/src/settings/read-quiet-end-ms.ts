import type { ReadTx } from '@heynixie/kernel';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';
import { notificationsSettings } from './notifications-settings.ts';
import { pickQuietEndMs } from './pick-quiet-end-ms.ts';

// When the quiet hours that hold now end, or null outside them.
export async function readQuietEndMs(
  tx: ReadTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'readZone'>,
): Promise<number | null> {
  const settings = await notificationsSettings.read(tx);

  return pickQuietEndMs({
    quietHours: settings.values.quietHours,
    zone: await options.readZone(tx.wired),
    nowMs: tx.nowMs,
  });
}
