import type { Driver, ServiceInstance } from '@wringer/core';

// Lets the driver's browser turn notifications on with no vendor's push service, which a check must
// not reach. Each page registers with an address where nothing answers, made of keys that the page
// makes up, and the test build of nixie prints what it would send there.
export function addStandInPush<Name extends string, Client, ConfigInput>(
  driver: Driver<Name, Client, ConfigInput>,
): Driver<Name, Client, ConfigInput> {
  return {
    ...driver,
    configure: (input) => {
      const configured = driver.configure(input);

      if (!configured.ok) {
        return configured;
      }

      const prepared = configured.prepared;

      return {
        ok: true,
        prepared: {
          ...prepared,
          startService: (name, parts) => startWithPush(() => prepared.startService(name, parts)),
        },
      };
    },
  };
}

const pushStub = `(() => {
  if (globalThis.PushManager === undefined || !location.protocol.startsWith('http')) return;
  const name = 'stand-in-push';
  const toText = (bytes) => new Uint8Array(bytes).toBase64({ alphabet: 'base64url', omitPadding: true });
  const read = () => {
    const held = JSON.parse(localStorage.getItem(name));
    return held === null ? null : {
      endpoint: held.registration.endpoint,
      options: { applicationServerKey: Uint8Array.fromBase64(held.key, { alphabet: 'base64url' }).buffer },
      toJSON: () => held.registration,
      unsubscribe: async () => { localStorage.removeItem(name); return true; },
    };
  };
  // this Chrome has no notifications of its own, and says that the user blocked them
  const permission = 'stand-in-permission';
  Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem(permission) ?? 'default' });
  Notification.requestPermission = async () => {
    localStorage.setItem(permission, 'granted');
    return 'granted';
  };
  PushManager.prototype.getSubscription = async () => read();
  PushManager.prototype.subscribe = async (options) => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const [own, shown] = await Promise.all([
      crypto.subtle.exportKey('jwk', pair.privateKey),
      crypto.subtle.exportKey('raw', pair.publicKey),
    ]);
    const auth = toText(crypto.getRandomValues(new Uint8Array(16)));
    const registration = {
      endpoint: 'https://push.verify.test/send/' + own.d + '.' + auth,
      keys: { p256dh: toText(shown), auth },
    };
    localStorage.setItem(name, JSON.stringify({ registration, key: toText(options.applicationServerKey) }));
    return read();
  };
})()`;

// The driver launches the browser itself and hands it to nobody, so the launch is wrapped for as
// long as the driver starts.
async function startWithPush(start: () => Promise<ServiceInstance>): Promise<ServiceInstance> {
  const playwright = await import('playwright-core');

  const chromium = playwright.chromium;
  const launch = chromium.launch.bind(chromium);

  chromium.launch = async (options) => {
    const browser = await launch(options);

    const openContext = browser.newContext.bind(browser);

    browser.newContext = async (contextOptions) => {
      const context = await openContext(contextOptions);

      await context.addInitScript(pushStub);

      return context;
    };

    return browser;
  };

  try {
    return await start();
  } finally {
    // the library's own launch is on its class, so it shows again
    Reflect.deleteProperty(chromium, 'launch');
  }
}
