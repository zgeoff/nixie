import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { store } from '../mocks/store';
import { clickPageButton } from './click-page-button';
import { setupBrowserPush } from './setup-browser-push';
import { setupSignedInBrowser } from './setup-signed-in-browser';
import { startBuiltWeb } from './start-built-web';
import { startFrontProxy } from './start-front-proxy';
import { startStubAPI } from './start-stub-api';
import { waitForPage } from './wait-for-page';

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
    push,

    // the notices page turns notices on, which registers the service worker that shows a push
    turnNoticesOn: async () => {
      await view.navigate(`${app.url}/notices`);
      await push.stubPushService();

      await clickPageButton(view, 'Turn on notices');

      await waitForPage(
        view,
        "document.body.innerText.includes('Notices are on for this browser.')",
      );
    },
  };
}

test('it shows a delivered push as a notice, and a tap on it opens its link', async () => {
  const ctx = await setupTest();

  await ctx.turnNoticesOn();

  await ctx.push.deliverPush({
    text: 'nixie has 1 thing for you.',
    link: `${ctx.appURL}/proposals`,
    isLoud: true,
  });

  await waitFor(
    async () => {
      const notices = await ctx.push.readNotices();

      expect(notices).toBe(
        JSON.stringify([['nixie has 1 thing for you.', false, `${ctx.appURL}/proposals`]]),
      );
    },
    { timeout: 8000 },
  );

  await ctx.push.tapNotice(`${ctx.appURL}/proposals`);

  await waitForPage(ctx.view, "location.pathname === '/proposals'");
});

test('it fails a tap on a link that no notice on screen holds', async () => {
  const ctx = await setupTest();

  await ctx.turnNoticesOn();

  await ctx.push.deliverPush({
    text: 'nixie has 1 thing for you.',
    link: `${ctx.appURL}/proposals`,
    isLoud: true,
  });

  await waitFor(
    async () => {
      const notices = await ctx.push.readNotices();

      expect(notices).toBe(
        JSON.stringify([['nixie has 1 thing for you.', false, `${ctx.appURL}/proposals`]]),
      );
    },
    { timeout: 8000 },
  );

  expect(ctx.push.tapNotice(`${ctx.appURL}/call?ring=cq4t7w`)).rejects.toThrow(
    'no notice on screen links to',
  );
});
