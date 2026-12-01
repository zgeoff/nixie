import type { PushSubscriptionInput } from '@heynixie/contract';
import { pushSubscriptionSchema } from '@heynixie/contract';
import { decodePushKey } from './decode-push-key';

export type NoticeOutcome = 'on' | 'denied';

export interface NoticeTarget {
  // the VAPID public key, as base64url text
  readonly publicKey: string;
  readonly writeSubscription: (subscription: PushSubscriptionInput) => Promise<unknown>;
}

// Whether this browser can receive web push at all.
export function isNoticeSupported(): boolean {
  return (
    'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis
  );
}

// Asks for the permission, starts the service worker, subscribes the browser to its push service
// and hands the subscription to nixie. The permission prompt needs the tap that calls this.
export async function enableNotices(target: NoticeTarget): Promise<NoticeOutcome> {
  const permission = await Notification.requestPermission();

  if (permission !== 'granted') {
    return 'denied';
  }

  await navigator.serviceWorker.register('/service-worker.js');

  const registration = await navigator.serviceWorker.ready;

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodePushKey(target.publicKey),
  });

  await target.writeSubscription(pushSubscriptionSchema.parse(subscription.toJSON()));

  return 'on';
}
