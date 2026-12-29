import invariant from 'tiny-invariant';
import type { BrowserPush, HeldPush, PushRegistration } from './types.ts';

const workerPath = '/service-worker.js';

// Web push as the browser itself gives it.
export const browserPush: BrowserPush = {
  readHeld: async (): Promise<HeldPush> => {
    const isIOS =
      /iPhone|iPad|iPod/u.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (
      isIOS &&
      !globalThis.matchMedia('(display-mode: standalone)').matches &&
      !('standalone' in navigator && navigator.standalone === true)
    ) {
      return { kind: 'install' };
    }

    if (!isPushSupported()) {
      return { kind: 'unsupported' };
    }

    if (Notification.permission === 'denied') {
      return isIOS ? { kind: 'blocked-app' } : { kind: 'blocked' };
    }

    const subscription = await readSubscription();

    if (Notification.permission !== 'granted' || subscription === null) {
      return { kind: 'off' };
    }

    const key = subscription.options.applicationServerKey;

    return {
      kind: 'held',
      registration: toRegistration(subscription),
      publicKey:
        key === null
          ? null
          : new Uint8Array(key).toBase64({ alphabet: 'base64url', omitPadding: true }),
    };
  },
  register: async (publicKey) => {
    const permission = await Notification.requestPermission();

    if (permission !== 'granted') {
      return null;
    }

    await navigator.serviceWorker.register(workerPath);

    const worker = await navigator.serviceWorker.ready;

    const subscription = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.fromBase64(publicKey, { alphabet: 'base64url' }),
    });

    return toRegistration(subscription);
  },
  unregister: async () => {
    const subscription = await readSubscription();

    if (
      subscription !== null &&
      !(await subscription.unsubscribe()) &&
      (await readSubscription()) !== null
    ) {
      throw new Error('The browser kept its push subscription.');
    }
  },
};

function isPushSupported(): boolean {
  return (
    'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis
  );
}

async function readSubscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.getRegistration(workerPath);
  const subscription = await worker?.pushManager.getSubscription();

  return subscription ?? null;
}

function toRegistration(subscription: PushSubscription): PushRegistration {
  const written = subscription.toJSON();
  const p256dh = written.keys?.['p256dh'];
  const auth = written.keys?.['auth'];

  invariant(
    written.endpoint !== undefined && p256dh !== undefined && auth !== undefined,
    'a push registration has an address and both keys',
  );

  return { endpoint: written.endpoint, keys: { p256dh, auth } };
}
