import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { watchFrameOrigins } from './watch-frame-origins.ts';

async function setupTest() {
  const browser = await startTestBrowser({
    pages: {
      '/': buildFramePage((port) => `https://reef.example:${port}/inner`),
      '/inner': '<p>coral</p>',
    },
  });

  await browser.open('/');

  const page = browser.state.tabs.get('t1')?.page;

  invariant(page !== undefined, 'the tab is open');

  // the page has loaded once its frame has
  await page.waitForLoadState('load');

  return { ...browser, page };
}

test('it remembers each site behind the title of a background tab, without its child frames', async () => {
  const ctx = await setupTest();

  const watch = watchFrameOrigins(ctx.page, { countsPage: true });
  const next = `https://kelp.example:${String(ctx.site.port)}`;

  await ctx.page.goto(`${next}/inner`);

  const sites = await watch.end(true);

  expect(sites).toStrictEqual([ctx.shop, next]);
});

test('it names the site of a frame that left before the end', async () => {
  const ctx = await setupTest();

  const watch = watchFrameOrigins(ctx.page, { countsPage: false });

  await ctx.page.evaluate("document.querySelector('iframe').remove()");

  const origins = await watch.end();

  expect(origins).toStrictEqual([`https://reef.example:${String(ctx.site.port)}`]);
});

test('it names each site that a frame went through, and the page when it counts', async () => {
  const ctx = await setupTest();

  const watch = watchFrameOrigins(ctx.page, { countsPage: true });
  const other = `https://kelp.example:${String(ctx.site.port)}`;

  await ctx.page.frames()[1]?.goto(`${other}/inner`);

  const origins = await watch.end();

  expect(origins).toStrictEqual([ctx.shop, `https://reef.example:${String(ctx.site.port)}`, other]);
});
