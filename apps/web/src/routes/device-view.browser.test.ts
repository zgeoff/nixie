import { expect, onTestFinished, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { waitFor } from '@zgeoff/testing';
import { deviceStore } from '../test-utils/mocks/device-store';
import { store } from '../test-utils/mocks/store';
import { setupSignedInBrowser } from '../test-utils/setup-signed-in-browser';
import { startBuiltWeb } from '../test-utils/start-built-web';
import { startFrontProxy } from '../test-utils/start-front-proxy';
import { startStubAPI } from '../test-utils/start-stub-api';
import { waitForPage } from '../test-utils/wait-for-page';

async function setupTest() {
  const api = startStubAPI();

  const web = await startBuiltWeb(api.url);

  const proxy = startFrontProxy({ apiURL: api.url, webURL: web.url });

  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({});

  await setupSignedInBrowser(view, { appURL: proxy.url, token: session.token });

  return {
    view,
    proxy,
    api,
    openIdle: async () => {
      await view.navigate(`${proxy.url}/device-view`);

      await waitForPage(
        view,
        `document.querySelector('[aria-label="Device view"] h1')?.innerText === 'Saturday'`,
        8000,
      );
    },
    readBottom: () =>
      view.evaluate(
        `document.querySelector('[aria-label="Device view"]').getBoundingClientRect().bottom`,
      ),
    readHeight: () =>
      view.evaluate(
        `document.querySelector('[aria-label="Device view"]').getBoundingClientRect().height`,
      ),

    addRowAbove: (heightPx: number) =>
      view.evaluate(
        `(() => { const row = document.createElement('div'); row.style.height = '${String(heightPx)}px'; document.querySelector('[aria-label="Device view"]').before(row); return true; })()`,
      ),
    readLastResizeHeight: () => {
      const last = deviceStore.resizes.findMany().at(-1);

      return last === undefined ? null : last.height / last.pixelRatio;
    },
  };
}

test('it keeps Device view live without reporting a visible user until they return to chat', async () => {
  const ctx = await setupTest();

  const beats = () => ctx.api.requests.filter((request) => request.path === '/rpc/sessions/shown');

  await waitFor(() => {
    expect(beats()).toHaveLength(1);
  });

  await ctx.openIdle();
  await ctx.view.evaluate("document.dispatchEvent(new Event('visibilitychange'))");

  await waitFor(() => {
    expect(ctx.readLastResizeHeight()).toBeGreaterThan(0);
  });

  expect(beats()).toHaveLength(1);

  await ctx.view.navigate(`${ctx.proxy.url}/`);

  await waitFor(() => {
    expect(beats()).toHaveLength(2);
  });
});

test.each(['direct', 'menu'])(
  'it runs an HTML region on a %s visit to Device view',
  async (entry) => {
    deviceStore.layoutHolder.layout = {
      columns: ['1fr'],
      rows: ['1fr'],
      regions: [
        {
          name: 'marsh',
          column: 1,
          row: 1,
          columnSpan: 1,
          rowSpan: 1,
          background: null,
          content: { kind: 'html', frame: 'f1', images: [] },
          shown: 'sh1',
          until: null,
        },
      ],
    };

    const ctx = await setupTest();

    ctx.api.serveFrame('f1', "<script>nixie.send('loaded', { count: 1 });</script>");

    await waitForPage(
      ctx.view,
      'document.querySelector(\'button[aria-label="Menu"]:enabled\') !== null',
    );

    const open = {
      direct: () => ctx.view.navigate(`${ctx.proxy.url}/device-view`),
      menu: async () => {
        await ctx.view.click('button[aria-haspopup="dialog"]');

        await waitForPage(
          ctx.view,
          `document.querySelector('dialog[open] nav a[href="/device-view"]') !== null`,
        );

        await ctx.view.evaluate(
          `document.querySelector('dialog nav a[href="/device-view"]').scrollIntoView({block: "center"})`,
        );

        await ctx.view.click('dialog nav a[href="/device-view"]');
      },
    };

    await ctx.view.evaluate('window.startedInChat = true');
    await open[entry]();

    await waitForPage(
      ctx.view,
      `document.querySelector('[aria-label="Device view"] iframe[title="Page marsh"]') !== null`,
    );

    const keptDocument = await ctx.view.evaluate('window.startedInChat === true');

    expect(keptDocument).toBe(entry === 'menu');

    await waitFor(
      () => {
        const requests = ctx.api.requests.filter(
          (request) => request.path === '/rpc/device/frames/f1',
        );

        const events = deviceStore.pageEvents.findMany().map((event) => event.name);

        expect({ requests: requests.length, events }).toStrictEqual({
          requests: 1,
          events: ['loaded'],
        });
      },
      { timeoutMs: 3000 },
    );
  },
);

test('it ends at the bottom of the window when a row sits above it, and reports that height', async () => {
  const ctx = await setupTest();

  await ctx.openIdle();
  await ctx.addRowAbove(90);

  await waitForPage(
    ctx.view,
    `Math.round(document.querySelector('[aria-label="Device view"]').getBoundingClientRect().bottom) === innerHeight`,
    8000,
  );

  const height = await ctx.readHeight();

  await waitForCondition(() => ctx.readLastResizeHeight() === Math.round(Number(height)), {
    intervalMs: 50,
    timeoutMs: 5000,
  });

  const bottom = await ctx.readBottom();
  const windowHeight = await ctx.view.evaluate('innerHeight');

  expect(bottom).toBe(windowHeight);
});

test('it scrolls long material to its last line on a window shorter than the material', async () => {
  const ctx = await setupTest();

  await ctx.openIdle();

  await ctx.view.evaluate(
    `(() => {
      const screen = document.querySelector('[data-testid="screen"]');
      const list = document.createElement('ul');

      for (let line = 1; line <= 60; line += 1) {
        const item = document.createElement('li');

        item.textContent = 'Line ' + line;
        list.append(item);
      }

      screen.append(list);

      return true;
    })()`,
  );

  await ctx.view.scroll(0, 100_000);

  await waitForPage(
    ctx.view,
    `(() => {
      const screen = document.querySelector('[data-testid="screen"]');
      const last = screen.querySelector('li:last-child').getBoundingClientRect();
      const frame = screen.getBoundingClientRect();

      return screen.scrollTop > 0 && last.bottom <= frame.bottom;
    })()`,
    8000,
  );
});
