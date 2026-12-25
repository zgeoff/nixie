import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { makeOriginLog } from '../takeover/make-origin-log.ts';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { adoptOpenPages } from './adopt-open-pages.ts';
import { trackHoldPages } from './track-hold-pages.ts';

async function setupTest() {
  const browser = await startTestBrowser({
    pages: {
      '/': '<p>page</p>',
      '/opener': (_request, port) =>
        new Response(
          `<button style="width: 200px; height: 100px" onclick="window.open('https://popup.example:${String(port)}/')">open</button>`,
          { headers: { 'Content-Type': 'text/html' } },
        ),
    },
  });

  const log = makeOriginLog();

  trackHoldPages(browser.state, log);

  const nameSite = (name: string): string => `https://${name}.example:${String(browser.site.port)}`;

  return {
    log,
    nameSite,
    state: browser.state,

    // opens a page as a person does, with no ask of nixie's
    openPage: async (name: string, path = '/') => {
      const page = await browser.state.context.newPage();

      await page.goto(`${nameSite(name)}${path}`);

      return page;
    },
  };
}

test('it lists the site of each page a hold navigates, in order', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage('one');

  ctx.log.begin(page.url());

  await page.goto(`${ctx.nameSite('two')}/`);

  expect(ctx.log.end()).toStrictEqual([ctx.nameSite('one'), ctx.nameSite('two')]);
});

test('it lists no site for a page that says it came into view', async () => {
  const ctx = await setupTest();
  const first = await ctx.openPage('one');
  const second = await ctx.openPage('two');

  ctx.log.begin(second.url());

  await first.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  await second.goto(`${ctx.nameSite('three')}/`);

  expect(ctx.log.end()).toStrictEqual([ctx.nameSite('two'), ctx.nameSite('three')]);
});

test('it adds a tab that a person opens during a hold, and drops it when it closes', async () => {
  const ctx = await setupTest();

  ctx.log.begin(null);

  const page = await ctx.openPage('one');

  await waitFor(() => {
    expect([...ctx.state.tabs.values()].map((tab) => tab.page)).toStrictEqual([page]);
  });

  await page.close();

  await waitFor(() => {
    expect(ctx.state.tabs.size).toBe(0);
  });
});

test('it names a page once when the hold ends while its tab is being made', async () => {
  const ctx = await setupTest();

  const adopted = Promise.withResolvers<void>();

  ctx.log.begin(null);

  // told of the page right after the hold's own listener
  ctx.state.context.once('page', () => {
    adopted.resolve(adoptOpenPages(ctx.state));
  });

  const page = await ctx.openPage('one');

  await adopted.promise;

  const named = [...ctx.state.tabs.values()].filter((tab) => tab.page === page);

  expect(named).toBeArrayOfSize(1);
});

test('it adds no tab when no hold is open', async () => {
  const ctx = await setupTest();

  await ctx.openPage('one');

  expect(ctx.state.tabs.size).toBe(0);
});

test('it leaves a tab that an ask opens to the ask', async () => {
  const ctx = await setupTest();

  ctx.log.begin(null);

  ctx.state.isOpening = true;

  await ctx.openPage('one');

  expect(ctx.state.tabs.size).toBe(0);
});

test('it lists the site of a tab that a click opened, after the site that was in view', async () => {
  const ctx = await setupTest();
  const opener = await ctx.openPage('one', '/opener');

  ctx.log.begin(opener.url());

  const popup = ctx.state.context.waitForEvent('page');

  await opener.mouse.click(100, 50);

  const opened = await popup;

  await opened.waitForURL(`${ctx.nameSite('popup')}/`);

  expect(ctx.log.end()).toStrictEqual([ctx.nameSite('one'), ctx.nameSite('popup')]);
});
