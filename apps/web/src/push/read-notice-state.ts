import { pushSubscriptionSchema } from '@heynixie/contract';
import type { PushSubscriptionInput } from '@heynixie/contract';
import { isNoticeSupported } from './enable-notices';

export type NoticeState = 'unsupported' | 'denied' | 'off' | 'on';

// What this browser does about notices now. A subscription that the browser holds is handed to
// nixie again, so a failed write, or a sign-out that deleted the stored one, never leaves the page
// saying notices are on while nixie has nowhere to send them.
export async function readNoticeState(
  writeSubscription: (subscription: PushSubscriptionInput) => Promise<unknown>,
): Promise<NoticeState> {
  if (!isNoticeSupported()) {
    return 'unsupported';
  }

  if (Notification.permission === 'denied') {
    return 'denied';
  }

  const registration = await navigator.serviceWorker.getRegistration('/service-worker.js');
  const subscription = await registration?.pushManager.getSubscription();

  if (
    Notification.permission !== 'granted' ||
    subscription === null ||
    subscription === undefined
  ) {
    return 'off';
  }

  try {
    await writeSubscription(pushSubscriptionSchema.parse(subscription.toJSON()));
  } catch {
    return 'off';
  }

  return 'on';
}
