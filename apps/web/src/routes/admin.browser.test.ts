import { expect, onTestFinished, test } from 'bun:test';
import { adminStore } from '../test-utils/mocks/admin-store';
import { store } from '../test-utils/mocks/store';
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

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({ deviceName: 'laptop' });

  await setupSignedInBrowser(view, { appURL: app.url, token: session.token });

  return {
    view,
    waitForPage: (expression: string) => waitForPage(view, expression, 8000),
    openPage: async () => {
      await view.navigate(`${app.url}/admin`);
    },
  };
}

test('it shows the model gateway, each plan login and the last good backup', async () => {
  const ctx = await setupTest();

  adminStore.health.current = {
    gateway: { state: 'reachable', isLost: false, routes: [] },
    planLogins: {
      state: 'read',
      logins: [{ route: 'plan-a', status: 'failing', planType: 'plus' }],
    },
    backup: { state: 'on', lastGoodAt: new Date('2026-12-01T09:30:00Z') },
  };

  await ctx.openPage();
  await ctx.waitForPage(`document.querySelector('dl[aria-label="Health"]') !== null`);

  const text = await ctx.view.evaluate(
    `document.querySelector('dl[aria-label="Health"]').innerText`,
  );

  expect(text).toInclude('Answering, and no route is at its limit.');
  expect(text).toInclude('plan-a (plus): failing');
  expect(text).toInclude('Last good backup: 2026-12-01 09:30 UTC.');
});

test('it links to spending, proposals and mandates', async () => {
  const ctx = await setupTest();

  await ctx.openPage();

  await ctx.waitForPage(
    `document.querySelector('section[aria-labelledby="admin-pages"] a') !== null`,
  );

  const hrefs = await ctx.view.evaluate(
    `[...document.querySelectorAll('section[aria-labelledby="admin-pages"] a')].map((a) => a.getAttribute('href')).join(' ')`,
  );

  expect(hrefs).toBe('/spend /proposals /mandates');
});
