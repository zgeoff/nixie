import { expect, onTestFinished, test } from 'bun:test';
import { pushNoticePayloadSchema } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import { z } from 'zod';
import { pushStore } from '../mocks/push-store';
import { store } from '../mocks/store';
import { clickPageButton } from '../test-utils/click-page-button';
import { setupSignedInBrowser } from '../test-utils/setup-signed-in-browser';
import { startBuiltWeb } from '../test-utils/start-built-web';
import { startFrontProxy } from '../test-utils/start-front-proxy';
import { startStubAPI } from '../test-utils/start-stub-api';
import { waitForPage } from '../test-utils/wait-for-page';

async function setupTest() {
  const api = startStubAPI();

  const web = await startBuiltWeb(api.url);

  const app = startFrontProxy({ apiURL: api.url, webURL: web.url });

  const view = new Bun.WebView({ backend: 'chrome' });

  // Bun runs one Chrome for the whole test process, and its views share one cookie jar, so each
  // test starts from an empty one.
  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({ deviceName: 'laptop' });

  await setupSignedInBrowser(view, { appURL: app.url, token: session.token });

  const registration = { id: '' };
  const workerRegistrationSchema = z.object({ registrationId: z.string() });
  const registrationUpdateSchema = z.object({ registrations: z.array(workerRegistrationSchema) });

  view.addEventListener('ServiceWorker.workerRegistrationUpdated', (event) => {
    const data: unknown = Reflect.get(event, 'data');
    const updated = registrationUpdateSchema.parse(data);

    registration.id = updated.registrations[0]?.registrationId ?? registration.id;
  });

  await view.cdp('ServiceWorker.enable');
  await view.cdp('Browser.grantPermissions', { permissions: ['notifications'], origin: app.url });

  onTestFinished(async () => {
    // a page of this origin, because a blank page has no service worker API
    await view.navigate(`${app.url}/service-worker.js`);

    await view.evaluate(
      `navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((one) => one.unregister())))`,
    );
  });

  onTestFinished(() => {
    view.close();
  });

  return {
    appURL: app.url,
    view,

    // Headless Chrome cannot reach the browser vendor's push service, so the page hands out the
    // subscription that this push service stand-in would have made.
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

    // What the push service delivers to the browser, which the browser's push client hands the
    // service worker in place of an encrypted message.
    deliverPush: (payload: unknown) =>
      view.cdp('ServiceWorker.deliverPushMessage', {
        origin: new URL(app.url).origin,
        registrationId: registration.id,
        data: JSON.stringify(pushNoticePayloadSchema.parse(payload)),
      }),

    // The user's tap on the notice on screen. Chrome refuses waitUntil on an event that a script
    // creates, but the handler's work still starts, so the worker's focus and openWindow calls are
    // recorded in place of calls that only a real tap may make. Answers the calls the tap made.
    tapNotice: async (): Promise<unknown> => {
      const workerMessageSchema = z.object({ sessionId: z.string(), message: z.string() });
      const valueSchema = z.object({ value: z.string() });
      const evaluationSchema = z.object({ result: valueSchema });
      const workerAnswerSchema = z.object({ result: evaluationSchema });

      const targets = await view.cdp<{ targetInfos: { targetId: string; url: string }[] }>(
        'Target.getTargets',
      );

      const worker = targets.targetInfos.find((info) => info.url.endsWith('/service-worker.js'));

      const attached = await view.cdp<{ sessionId: string }>('Target.attachToTarget', {
        targetId: worker?.targetId,
        flatten: false,
      });

      const answered = new Promise<unknown>((resolve) => {
        view.addEventListener('Target.receivedMessageFromTarget', (event) => {
          const received = workerMessageSchema.safeParse(Reflect.get(event, 'data'));

          if (!received.success || received.data.sessionId !== attached.sessionId) {
            return;
          }

          const message: unknown = JSON.parse(received.data.message);

          if (workerAnswerSchema.safeParse(message).success) {
            resolve(message);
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
            returnByValue: true,
            expression: `(async () => {
              const calls = [];

              WindowClient.prototype.focus = function () {
                calls.push(['focus', this.url]);

                return Promise.resolve(this);
              };

              clients.openWindow = (url) => {
                calls.push(['openWindow', url]);

                return Promise.resolve(null);
              };

              const [notification] = await registration.getNotifications();

              dispatchEvent(new NotificationEvent('notificationclick', { notification }));

              const deadline = Date.now() + 5000;

              while (calls.length === 0 && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 25));
              }

              return JSON.stringify(calls);
            })()`,
          },
        }),
      });

      const message = await answered;

      const answer = workerAnswerSchema.parse(message);

      return JSON.parse(answer.result.result.value);
    },
    readNotices: () =>
      view.evaluate(
        `navigator.serviceWorker.ready.then((ready) => ready.getNotifications()).then((all) => JSON.stringify(all.map((one) => [one.body, one.silent, one.data.link])))`,
      ),
    readSubscriptions: () =>
      pushStore.subscriptions.all().map((row) => ({
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
      })),
  };
}

test('it stores the subscription of a browser that turns notices on', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  expect(ctx.readSubscriptions()).toStrictEqual([
    {
      endpoint: 'https://push.example.test/send/browser-one',
      p256dh: 'browser-key',
      auth: 'browser-secret',
    },
  ]);
});

test('it shows the notice that a subscribed browser receives, and a tap opens the proposals', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  await ctx.deliverPush({
    text: 'nixie has 3 things for you.',
    link: `${ctx.appURL}/proposals`,
    isLoud: true,
  });

  await waitFor(
    async () => {
      const notices = await ctx.readNotices();

      expect(notices).toBe(
        JSON.stringify([['nixie has 3 things for you.', false, `${ctx.appURL}/proposals`]]),
      );
    },
    { timeout: 8000 },
  );

  const calls = await ctx.tapNotice();

  await waitForPage(ctx.view, "location.pathname === '/proposals'");

  expect(calls).toStrictEqual([['focus', `${ctx.appURL}/proposals`]]);
});

test('it opens the proposals in a window when a tap finds no tab of nixie open', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  await ctx.deliverPush({
    text: 'nixie has 3 things for you.',
    link: `${ctx.appURL}/proposals`,
    isLoud: true,
  });

  await waitFor(
    async () => {
      const notices = await ctx.readNotices();

      expect(JSON.parse(String(notices))).toHaveLength(1);
    },
    { timeout: 8000 },
  );

  await ctx.view.navigate('about:blank');

  const calls = await ctx.tapNotice();

  expect(calls).toStrictEqual([['openWindow', `${ctx.appURL}/proposals`]]);
});

test('it offers the button again when nixie fails to store the subscription', async () => {
  const ctx = await setupTest();

  // the click's own write fails, and so does the page's write after it, which hands the
  // subscription over again
  pushStore.calls.failuresLeft = 2;

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices did not turn on. Try again.')",
  );

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  expect(ctx.readSubscriptions()).toHaveLength(1);
});
