import { pushNoticePayloadSchema } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface BrowserPush {
  // Headless Chrome cannot reach the browser vendor's push service, so the page hands out the
  // subscription that this push service stand-in would have made. Call it on the notices page.
  readonly stubPushService: () => Promise<unknown>;

  // What the push service delivers to the browser, which the browser's push client hands the
  // service worker in place of an encrypted message.
  readonly deliverPush: (payload: unknown) => Promise<unknown>;

  // The user's tap on the notice on screen that links to the link. Headless Chrome has no
  // notification tray to tap, so the worker is handed the click event itself and runs its own
  // handler against the real clients API. It fails when no notice on screen links there.
  readonly tapNotice: (link: string) => Promise<void>;

  // the body, the silence and the link of each notice on screen, as JSON text
  readonly readNotices: () => Promise<unknown>;
}

const workerRegistrationSchema = z.object({ registrationId: z.string() });
const registrationUpdateSchema = z.object({ registrations: z.array(workerRegistrationSchema) });

// Lets the view's pages of the app's origin show notices, and follows the service worker that the
// notices page registers, so a test can deliver a push to it and tap the notice it shows.
export async function setupBrowserPush(view: Bun.WebView, appURL: string): Promise<BrowserPush> {
  const registration = { id: '' };

  view.addEventListener('ServiceWorker.workerRegistrationUpdated', (event) => {
    const data: unknown = Reflect.get(event, 'data');
    const updated = registrationUpdateSchema.parse(data);

    registration.id = updated.registrations[0]?.registrationId ?? registration.id;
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
    deliverPush: (payload) =>
      view.cdp('ServiceWorker.deliverPushMessage', {
        origin: new URL(appURL).origin,
        registrationId: registration.id,
        data: JSON.stringify(pushNoticePayloadSchema.parse(payload)),
      }),
    tapNotice: (link) => tapNotice(view, appURL, link),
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

async function tapNotice(view: Bun.WebView, appURL: string, link: string): Promise<void> {
  const targets = await view.cdp<{ targetInfos: { targetId: string; url: string }[] }>(
    'Target.getTargets',
  );

  // the views of a test process share one Chrome, so the worker is the one of this app's origin
  const workerURL = new URL('/service-worker.js', appURL).href;

  const worker = targets.targetInfos.find((info) => info.url === workerURL);

  invariant(worker !== undefined, 'no service worker runs to show a notice');

  const attached = await view.cdp<{ sessionId: string }>('Target.attachToTarget', {
    targetId: worker.targetId,
    flatten: false,
  });

  const answered = new Promise<z.output<typeof evaluateAnswerSchema>>((resolve) => {
    view.addEventListener('Target.receivedMessageFromTarget', (event) => {
      const received = workerMessageSchema.safeParse(Reflect.get(event, 'data'));

      if (!received.success || received.data.sessionId !== attached.sessionId) {
        return;
      }

      const answer = evaluateAnswerSchema.safeParse(JSON.parse(received.data.message));

      if (answer.success) {
        resolve(answer.data);
      }
    });
  });

  await view.cdp('Target.sendMessageToTarget', {
    sessionId: attached.sessionId,
    message: JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: {
        awaitPromise: true,
        expression: `(async () => {
          const notification = (await registration.getNotifications()).find(
            (one) => one.data.link === ${JSON.stringify(link)},
          );

          if (notification === undefined) {
            throw new Error('no notice on screen links to ' + ${JSON.stringify(link)});
          }

          dispatchEvent(new NotificationEvent('notificationclick', { notification }));
        })()`,
      },
    }),
  });

  const answer = await answered;

  invariant(answer.result?.exceptionDetails === undefined, `no notice on screen links to ${link}`);
}
