import { expect, mock, onTestFinished, test } from 'bun:test';
import { browserPush } from './browser-push.ts';

function setupTest() {
  const bytes = Uint8Array.of(251, 255, 239, 0).buffer;

  const registration = {
    endpoint: 'https://push.example.test/orchard',
    keys: { p256dh: 'orchard-public', auth: 'orchard-auth' },
  };

  const subscription = {
    options: { applicationServerKey: bytes },
    toJSON: () => registration,
  };

  const subscribe = mock<(options: PushSubscriptionOptionsInit) => Promise<typeof subscription>>(
    () => Promise.resolve(subscription),
  );

  const worker = {
    pushManager: { subscribe, getSubscription: () => Promise.resolve(subscription) },
  };

  const properties = [
    [navigator, 'userAgent', 'iPhone'],
    [
      navigator,
      'serviceWorker',
      {
        register: () => Promise.resolve(worker),
        getRegistration: () => Promise.resolve(worker),
        ready: Promise.resolve(worker),
      },
    ],
    [globalThis, 'matchMedia', () => ({ matches: true })],
    [globalThis, 'PushManager', {}],
    [
      globalThis,
      'Notification',
      { permission: 'granted', requestPermission: () => Promise.resolve('granted') },
    ],
    [Uint8Array, 'fromBase64', undefined],
    [Uint8Array.prototype, 'toBase64', undefined],
  ] as const;

  for (const [target, name, value] of properties) {
    const original = Object.getOwnPropertyDescriptor(target, name);

    Object.defineProperty(target, name, { configurable: true, value });

    onTestFinished(() => {
      if (original === undefined) {
        Reflect.deleteProperty(target, name);
      } else {
        Object.defineProperty(target, name, original);
      }
    });
  }

  return { bytes, registration, subscribe };
}

test('it registers push in a Home Screen app without typed-array Base64 methods', async () => {
  const ctx = setupTest();

  const registered = await browserPush.register('-__vAA');

  expect({ registered, calls: ctx.subscribe.mock.calls }).toStrictEqual({
    registered: ctx.registration,
    calls: [[{ userVisibleOnly: true, applicationServerKey: ctx.bytes }]],
  });
});

test('it reads a held push key in a Home Screen app without typed-array Base64 methods', async () => {
  const ctx = setupTest();

  const held = await browserPush.readHeld();

  expect(held).toStrictEqual({
    kind: 'held',
    registration: ctx.registration,
    publicKey: '-__vAA',
  });
});
