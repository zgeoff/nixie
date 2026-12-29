import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

export async function readLiveSession(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  cause: readonly SubjectRef[],
): Promise<string | null> {
  const sessionID = options.pickSessionID(cause);

  if (sessionID === null) {
    return null;
  }

  const isLive = await options.isSessionLive(tx.wired, sessionID);

  return isLive ? sessionID : null;
}
