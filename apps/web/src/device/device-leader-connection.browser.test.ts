import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { deviceStore } from '../test-utils/mocks/device-store';
import { mockLive } from '../test-utils/mocks/mock-live';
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

  const first = new Bun.WebView({ backend: 'chrome' });
  const second = new Bun.WebView({ backend: 'chrome' });
  const third = new Bun.WebView({ backend: 'chrome' });

  const tabs = [first, second, third] as const;

  for (const tab of tabs) {
    onTestFinished(() => {
      tab.close();
    });

    await tab.navigate('about:blank');
  }

  // Bun runs one Chrome for the whole test process, and its views share one cookie jar, so each
  // test starts from an empty one.
  await first.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({});

  await setupSignedInBrowser(first, { appURL: app.url, token: session.token });

  const showsSaturday = `document.querySelector('[aria-label="Device view"] h1')?.innerText === 'Saturday'`;

  return {
    tabs,
    appURL: app.url,
    hideLockManager: (tab: Bun.WebView) =>
      tab.cdp('Page.addScriptToEvaluateOnNewDocument', {
        source: 'delete Navigator.prototype.locks;',
      }),
    waitForSaturday: (tab: Bun.WebView) => waitForPage(tab, showsSaturday, 8000),
    readShowsSaturday: (tab: Bun.WebView) => tab.evaluate(showsSaturday),
  };
}

test('it keeps the other regions when a newer tab sends an unknown kind', async () => {
  const ctx = await setupTest();

  const [leader, follower] = ctx.tabs;

  await waitFor(() => {
    expect(mockLive.deviceOpenCount).toBe(1);
  });

  await follower.navigate(`${ctx.appURL}/device-view`);
  await ctx.waitForSaturday(follower);

  const cell = { columnSpan: 1, row: 1, rowSpan: 1, background: null, until: null };

  const events = {
    event: null,
    connection: 'open',
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    layout: {
      columns: ['1fr', '1fr'],
      rows: ['1fr'],
      regions: [
        { ...cell, name: 'bay', column: 1, shown: 'by7k8w2m3p', content: { kind: 'tides' } },
        {
          ...cell,
          name: 'note',
          column: 2,
          shown: 'nt3b9w2k7r',
          content: { kind: 'markdown', markdown: '# Low tide' },
        },
      ],
    },
  };

  const message = { kind: 'leader', tab: 'newer', events };

  await leader.evaluate(`(() => {
    const channel = new BroadcastChannel('nixie-device-stream');
    channel.postMessage(${JSON.stringify(message)});
    channel.close();
    return true;
  })()`);

  await waitForPage(
    follower,
    `document.querySelector('[data-region="note"] h1')?.textContent === 'Low tide'`,
  );

  const blank = await follower.evaluate(
    `document.querySelector('[data-region="bay"]')?.childElementCount`,
  );

  expect(blank).toBe(0);

  await waitFor(() => {
    expect(deviceStore.pageErrors.findMany()).toMatchObject([
      {
        region: 'bay',
        shown: 'by7k8w2m3p',
        message: 'This screen can’t display this content. Refresh the screen.',
      },
    ]);
  });
});

test('it holds one device stream for three tabs that each show the device view, and draws it in each', async () => {
  const ctx = await setupTest();

  for (const tab of ctx.tabs) {
    await tab.navigate(`${ctx.appURL}/device-view`);
    await ctx.waitForSaturday(tab);
  }

  await waitFor(
    () => {
      expect([mockLive.openCount, mockLive.deviceOpenCount]).toStrictEqual([3, 1]);
    },
    { timeout: 5000 },
  );

  const shown = await Promise.all(ctx.tabs.map((tab) => ctx.readShowsSaturday(tab)));

  expect(shown).toStrictEqual([true, true, true]);
});

test.each([
  ['a lock manager', false],
  ['no lock manager', true],
])(
  'it keeps the device stream where it is when each of three tabs with %s changes route',
  async (_title, isLockManagerHidden) => {
    const ctx = await setupTest();

    for (const tab of ctx.tabs) {
      await (isLockManagerHidden ? ctx.hideLockManager(tab) : Promise.resolve());

      await tab.navigate(`${ctx.appURL}/device-view`);
      await ctx.waitForSaturday(tab);
    }

    await waitFor(
      () => {
        expect(mockLive.deviceOpenCount).toBe(1);
      },
      { timeout: 5000 },
    );

    const openedBefore = mockLive.deviceOpenedCount;

    for (const tab of ctx.tabs) {
      await tab.evaluate("window.__TSR_ROUTER__.navigate({ to: '/tasks' })");

      await waitForPage(tab, "location.pathname === '/tasks'", 8000);
    }

    // a tab shows the device view's content again only once some tab holds the stream
    for (const tab of ctx.tabs) {
      await tab.evaluate("window.__TSR_ROUTER__.navigate({ to: '/device-view' })");
      await ctx.waitForSaturday(tab);
    }

    expect([mockLive.deviceOpenCount, mockLive.deviceOpenedCount - openedBefore]).toStrictEqual([
      1, 0,
    ]);
  },
);

test('it holds one device stream for three tabs of a browser with no lock manager', async () => {
  const ctx = await setupTest();

  const [first, second, third] = ctx.tabs;

  for (const tab of ctx.tabs) {
    await ctx.hideLockManager(tab);
  }

  await first.navigate(`${ctx.appURL}/device-view`);
  await second.navigate(`${ctx.appURL}/`);
  await third.navigate(`${ctx.appURL}/device-view`);

  const lockManagers = await Promise.all(
    ctx.tabs.map((tab) => tab.evaluate(`'locks' in navigator`)),
  );

  expect(lockManagers).toStrictEqual([false, false, false]);

  await ctx.waitForSaturday(first);
  await ctx.waitForSaturday(third);

  await waitFor(
    () => {
      expect([mockLive.openCount, mockLive.deviceOpenCount]).toStrictEqual([3, 1]);
    },
    { timeout: 5000 },
  );
});
