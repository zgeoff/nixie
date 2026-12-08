import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { pushStore } from '../mocks/push-store';
import { store } from '../mocks/store';
import { clickPageButton } from '../test-utils/click-page-button';
import { setupBrowserPush } from '../test-utils/setup-browser-push';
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

  const push = await setupBrowserPush(view, app.url);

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
    ...push,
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

  await ctx.tapNotice(`${ctx.appURL}/proposals`);

  await waitForPage(ctx.view, "location.pathname === '/proposals'");
});

test("it shows a ring under a tag of its own beside the notice on screen, and a tap opens the ring's link", async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await ctx.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  await ctx.deliverPush({
    text: 'nixie has 2 things for you.',
    link: `${ctx.appURL}/proposals`,
    isLoud: true,
  });

  await ctx.deliverPush({
    text: 'nixie is calling',
    link: `${ctx.appURL}/call?ring=cq4t7w`,
    isLoud: true,
  });

  await waitFor(
    async () => {
      const notices = await ctx.readNotices();

      expect(notices).toBe(
        JSON.stringify([
          ['nixie has 2 things for you.', false, `${ctx.appURL}/proposals`],
          ['nixie is calling', false, `${ctx.appURL}/call?ring=cq4t7w`],
        ]),
      );
    },
    { timeout: 8000 },
  );

  await ctx.tapNotice(`${ctx.appURL}/call?ring=cq4t7w`);

  await waitForPage(
    ctx.view,
    "location.pathname === '/call' && location.search === '?ring=cq4t7w'",
  );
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
