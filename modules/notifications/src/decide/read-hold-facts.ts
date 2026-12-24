import type { ReadTx } from '@heynixie/kernel';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { readQuietEndMs } from '../settings/read-quiet-end-ms.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';
import type { HoldFacts } from './pick-hold-until-ms.ts';

export async function readHoldFacts(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
): Promise<HoldFacts> {
  const settings = await notificationsSettings.read(tx);

  return {
    nowMs: tx.nowMs,
    isCallLive: options.calls === undefined ? false : await options.calls.isLive(tx.wired),
    shownAtMs: options.readLastShownAtMs(),
    presenceMs: settings.values.presenceSeconds * 1000,
    quietEndMs: await readQuietEndMs(tx, options),
  };
}
