import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import type { Page } from 'playwright-core';
import invariant from 'tiny-invariant';
import { buildFramePage } from '../test-utils/build-frame-page.ts';
import { readShownPage, startTestBrowser } from '../test-utils/start-test-browser.ts';
import { watchFrameOrigins } from './watch-frame-origins.ts';

async function setupTest() {
  const browser = await startTestBrowser({
    pages: {
      '/': '<p>shop</p>',
      '/blob':
        "<script>location = URL.createObjectURL(new Blob(['<p>coral</p>'], { type: 'text/html' }))</script>",
      '/framed': buildFramePage((port) => `https://reef.example:${port}/data`),
      '/data': "<script>location = 'data:text/html,<p>coral</p>'</script>",
    },
  });

  return {
    ...browser,
    reef: `https://reef.example:${String(browser.site.port)}`,
    findPage: (tab: string): Page => {
      const page = browser.state.tabs.get(tab)?.page;

      invariant(page !== undefined, () => `the tab ${tab} is open`);

      return page;
    },
  };
}

test('it remembers the site of a data frame removed during a read', async () => {
  const ctx = await setupTest();

  await ctx.open('/framed');

  const page = ctx.findPage('t1');

  await waitFor(() => {
    expect(page.frames()[1]?.url()).toStartWith('data:');
  });

  const watch = watchFrameOrigins(page, { countsPage: false });
  const detached = page.waitForEvent('framedetached');

  await page.evaluate("document.querySelector('iframe').remove()");

  await detached;

  const origins = await watch.end();

  expect(origins).toContain(ctx.reef);
});

test('it names the site that wrote a blank page of its own', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const opened = ctx.state.context.waitForEvent('page');

  await ctx
    .findPage('t1')
    .evaluate("(() => { open('').document.write('<title>Reef</title><p>coral</p>') })()");

  const popup = await opened;
  const origins = await watchFrameOrigins(popup, { countsPage: false }).end();

  expect(origins).toStrictEqual([ctx.shop]);
});

test('it names the site of a page at a blob address', async () => {
  const ctx = await setupTest();

  await ctx.open('/blob');

  const page = ctx.findPage('t1');

  await waitFor(() => {
    expect(page.url()).toStartWith('blob:');
  });

  const origins = await watchFrameOrigins(page, { countsPage: false }).end();

  expect(origins).toStrictEqual([ctx.shop]);
});

test('it names the site that a frame at a data address came from, and leaves the frame out with it', async () => {
  const ctx = await setupTest();

  await ctx.open('/framed');

  const page = ctx.findPage('t1');

  await waitFor(() => {
    expect(page.frames()[1]?.url()).toStartWith('data:');
  });

  const whole = await ctx.answer({ kind: 'read', tab: 't1', withPicture: false });

  const cut = await ctx.answer({
    kind: 'read',
    tab: 't1',
    withPicture: false,
    withheld: [ctx.reef],
  });

  expect(readShownPage(whole)).toMatchObject({
    frames: [ctx.reef],
    text: expect.stringContaining('coral'),
  });

  expect(readShownPage(cut).text).not.toContain('coral');
});

test('it names no site for a blank tab that nobody wrote to', async () => {
  const ctx = await setupTest();
  const page = await ctx.state.context.newPage();
  const origins = await watchFrameOrigins(page, { countsPage: true }).end();

  expect(origins).toStrictEqual([]);
});
