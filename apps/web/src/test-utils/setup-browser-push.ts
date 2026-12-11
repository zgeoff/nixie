import { pushNoticePayloadSchema } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface BrowserPush {
  // Headless Chrome cannot reach the browser vendor's push service, so the page hands out the
  // subscription that this push service stand-in would have made. Call it on the notices page.
  readonly stubPushService: () => Promise<unknown>;

  // What the push service delivers to the browser, which the browser's push client hands the
  // service worker in place of an encrypted message. It returns once the worker has shown the
  // push's notice, and fails when the worker shows none.
  readonly deliverPush: (payload: unknown) => Promise<void>;

  // The user's tap on the notice on screen that links to the link. Headless Chrome has no
  // notification tray to tap, so the worker is handed the click event itself and runs its own
  // handler against the real clients API. It fails when no notice on screen links there.
  readonly tapNotice: (link: string) => Promise<void>;

  // the body, the silence and the link of each notice on screen, as JSON text
  readonly readNotices: () => Promise<unknown>;
}

const workerRegistrationSchema = z.object({
  registrationId: z.string(),
  scopeURL: z.string(),
  isDeleted: z.boolean(),
});

const registrationUpdateSchema = z.object({ registrations: z.array(workerRegistrationSchema) });

const armNoticeWatch = `(() => {
  if (globalThis.harnessShowNotification === undefined) {
    const show = registration.showNotification.bind(registration);

    globalThis.harnessShowNotification = show;

    registration.showNotification = (...args) => {
      const shown = show(...args);

      shown.then(
        () => globalThis.harnessSettleNotice?.(true),
        () => globalThis.harnessSettleNotice?.(false),
      );

      return shown;
    };
  }

  globalThis.harnessNextNotice = new Promise((resolve) => {
    globalThis.harnessSettleNotice = resolve;
  });
})()`;

// A worker that Chrome restarted since the watch was armed has lost it, so the wait fails.
const waitForNextNotice = `(async () => {
  if (globalThis.harnessNextNotice === undefined) {
    throw new Error('the worker restarted and lost the watch');
  }

  const isShown = await Promise.race([
    globalThis.harnessNextNotice,
    new Promise((resolve) => setTimeout(() => resolve(false), 5000)),
  ]);

  if (!isShown) {
    throw new Error('no notice shown within 5 s');
  }
})()`;

// Lets the view's pages of the app's origin show notices, and follows the service worker that the
// notices page registers, so a test can deliver a push to it and tap the notice it shows.
export async function setupBrowserPush(view: Bun.WebView, appURL: string): Promise<BrowserPush> {
  const registration = { id: '' };

  const appScope = new URL('/', appURL).href;

  // Chrome also reports the workers of its own extensions, so only the app's scope counts.
  view.addEventListener('ServiceWorker.workerRegistrationUpdated', (event) => {
    const data: unknown = Reflect.get(event, 'data');
    const updated = registrationUpdateSchema.parse(data);
    const own = updated.registrations.filter((one) => one.scopeURL === appScope);
    const live = own.find((one) => !one.isDeleted);

    const isHeldDeleted = own.some(
      (one) => one.isDeleted && one.registrationId === registration.id,
    );

    registration.id = live?.registrationId ?? (isHeldDeleted ? '' : registration.id);
  });

  await view.cdp('ServiceWorker.enable');

  // one permission alone, because a grant of a list denies every permission it leaves out, such as
  // the microphone of a call
  await view.cdp('Browser.setPermission', {
    permission: { name: 'notifications' },
    setting: 'granted',
    origin: appURL,
  });

  return {
    stubPushService: () =>
      view.evaluate(`(() => {
        const subscription = {
          endpoint: 'https://push.example.test/send/browser-one',
          toJSON: () => ({
            endpoint: 'https://push.example.test/send/browser-one',
            keys: { p256dh: 'browser-key', auth: 'browser-secret' },
          }),
        };

        let held = null;

        PushManager.prototype.subscribe = async () => {
          held = subscription;

          return subscription;
        };

        PushManager.prototype.getSubscription = async () => held;

        return true;
      })()`),
    deliverPush: async (payload) => {
      // Chrome drops a notice for good when a read of the notices overlaps its showing, so a test
      // reads them only once the worker has shown the push's notice.
      const isArmed = await runInWorker(view, appURL, armNoticeWatch);

      invariant(isArmed, 'the service worker could not watch for its next notice');
      invariant(registration.id !== '', 'the app has no service worker registration');

      await view.cdp('ServiceWorker.deliverPushMessage', {
        origin: new URL(appURL).origin,
        registrationId: registration.id,
        data: JSON.stringify(pushNoticePayloadSchema.parse(payload)),
      });

      const isShown = await runInWorker(view, appURL, waitForNextNotice);

      invariant(isShown, 'the service worker showed no notice for the push');
    },
    tapNotice: async (link) => {
      const isTapped = await runInWorker(view, appURL, buildNoticeTap(link));

      invariant(isTapped, `no notice on screen links to ${link}`);
    },
    readNotices: () =>
      view.evaluate(
        `navigator.serviceWorker.ready.then((ready) => ready.getNotifications()).then((all) => JSON.stringify(all.map((one) => [one.body, one.silent, one.data.link])))`,
      ),
  };
}

const workerMessageSchema = z.object({ sessionId: z.string(), message: z.string() });

const evaluateAnswerSchema = z.object({
  id: z.literal(1),
  result: z.object({ exceptionDetails: z.unknown().optional() }).optional(),
});

async function runInWorker(
  view: Bun.WebView,
  appURL: string,
  expression: string,
): Promise<boolean> {
  const targets = await view.cdp<{ targetInfos: { targetId: string; url: string }[] }>(
    'Target.getTargets',
  );

  // the views of a test process share one Chrome, so the worker is the one of this app's origin
  const workerURL = new URL('/service-worker.js', appURL).href;

  const worker = targets.targetInfos.find((info) => info.url === workerURL);

  invariant(worker !== undefined, 'no service worker runs for the app');

  const attached = await view.cdp<{ sessionId: string }>('Target.attachToTarget', {
    targetId: worker.targetId,
    flatten: false,
  });

  const listener: { onMessage: (event: Event) => void } = { onMessage: () => {} };

  const answered = new Promise<z.output<typeof evaluateAnswerSchema>>((resolve) => {
    listener.onMessage = (event) => {
      const received = workerMessageSchema.safeParse(Reflect.get(event, 'data'));

      if (!received.success || received.data.sessionId !== attached.sessionId) {
        return;
      }

      const answer = evaluateAnswerSchema.safeParse(JSON.parse(received.data.message));

      if (answer.success) {
        resolve(answer.data);
      }
    };

    view.addEventListener('Target.receivedMessageFromTarget', listener.onMessage);
  });

  try {
    await view.cdp('Target.sendMessageToTarget', {
      sessionId: attached.sessionId,
      message: JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { awaitPromise: true, expression },
      }),
    });

    const answer = await answered;

    // a protocol error answers with no result at all
    return answer.result !== undefined && answer.result.exceptionDetails === undefined;
  } finally {
    view.removeEventListener('Target.receivedMessageFromTarget', listener.onMessage);

    // a worker that stopped has already closed the session
    await view.cdp('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(() => {});
  }
}

function buildNoticeTap(link: string): string {
  return `(async () => {
    const notification = (await registration.getNotifications()).find(
      (one) => one.data.link === ${JSON.stringify(link)},
    );

    if (notification === undefined) {
      throw new Error('no notice on screen links to ' + ${JSON.stringify(link)});
    }

    dispatchEvent(new NotificationEvent('notificationclick', { notification }));
  })()`;
}
