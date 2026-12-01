import { isNoticeSupported } from './enable-notices';

export type NoticeState = 'unsupported' | 'denied' | 'off' | 'on';

// What this browser does about notices now: it has no push, the user refused the permission, no
// subscription exists yet, or it holds one.
export async function readNoticeState(): Promise<NoticeState> {
  if (!isNoticeSupported()) {
    return 'unsupported';
  }

  if (Notification.permission === 'denied') {
    return 'denied';
  }

  const registration = await navigator.serviceWorker.getRegistration('/service-worker.js');
  const subscription = await registration?.pushManager.getSubscription();

  return Notification.permission === 'granted' &&
    subscription !== null &&
    subscription !== undefined
    ? 'on'
    : 'off';
}
