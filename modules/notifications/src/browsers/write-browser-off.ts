import type { WriteTx } from '@heynixie/kernel';
import { BROWSER_SUBJECT_TYPE } from '../constants.ts';
import type { NotificationsScope } from '../types.ts';

type WhyOff = 'replaced' | 'session-ended' | 'gone' | 'requested';

// Turns the browser off for good, and erases its endpoint and its keys. One that turns notifications on
// again is a new browser, so a late answer about the old one can't remove it.
export async function writeBrowserOff(
  tx: WriteTx<NotificationsScope>,
  browserID: string,
  why: WhyOff,
): Promise<void> {
  const subject = { type: BROWSER_SUBJECT_TYPE, id: browserID } as const;

  await tx.append({ kind: 'notifications.turned-off', subject, clear: { why } });
  await tx.forget(subject);
}
