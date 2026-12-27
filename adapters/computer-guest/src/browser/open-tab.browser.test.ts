import { expect, spyOn, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';

async function setupTest() {
  const arrived = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();

  const browser = await startTestBrowser({
    pages: {
      '/': '<title>Shop</title><script>fetch("/waiting")</script>',
      '/ready': '<title>Shop</title><button>Order</button>',
      '/stream': () =>
        new Response(
          new ReadableStream({
            start(stream) {
              stream.enqueue(
                new TextEncoder().encode(
                  '<title>Streaming</title><h1>Visible</h1><script>fetch("/waiting")</script>',
                ),
              );
            },
          }),
          { headers: { 'Content-Type': 'text/html' } },
        ),
      '/leaving': '<title>Leaving</title><script>location.href="/waiting"</script>',
      '/redirect': () => new Response(null, { status: 302, headers: { Location: '/' } }),
      '/waiting': () => {
        arrived.resolve();

        return response.promise;
      },
    },
  });

  const controller = new AbortController();

  const open = (path: string) =>
    browser.answer(
      { kind: 'open', url: browser.shop + path, withPicture: true },
      controller.signal,
    );

  return { ...browser, arrived, response, controller, open };
}

test('it keeps a visible document whose original response is still streaming', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/stream');

  await ctx.arrived.promise;

  const tab = ctx.state.tabs.get('t1');

  invariant(tab, 'the document committed');

  const visible = await tab.page.locator('h1').textContent();

  expect(visible).toBe('Visible');
  expect(tab.pendingLoads).toBe(1);

  ctx.controller.abort('take-over');

  await opening;

  ctx.response.resolve(new Response('late'));

  expect(tab.page.isClosed()).toBe(false);
});

test('it drops a committed document with a second navigation in flight', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/leaving');

  await ctx.arrived.promise;

  ctx.controller.abort('take-over');

  await opening;

  ctx.response.resolve(new Response('late'));

  expect(ctx.state.tabs.size).toBe(0);
});

test('it reports a stop when an ordinary abort closes the tab during a screenshot', async () => {
  const ctx = await setupTest();

  const [page] = ctx.state.context.pages();

  invariant(page, 'the browser starts on a blank page');

  const screenshot = page.screenshot.bind(page);

  spyOn(page, 'screenshot').mockImplementationOnce((options) => {
    ctx.controller.abort();

    return screenshot(options);
  });

  const answer = await ctx.open('/ready');

  expect(ctx.state.tabs.size).toBe(0);
  expect(answer).toStrictEqual({ kind: 'stopped', reason: 'failed', mayHaveActed: false });
});

test('it holds the guest turn past the abort grace period for a screenshot in progress', async () => {
  const ctx = await setupTest();

  const [page] = ctx.state.context.pages();

  invariant(page, 'the browser starts on a blank page');

  const screenshot = page.screenshot.bind(page);
  const order: string[] = [];

  spyOn(page, 'screenshot').mockImplementationOnce(async (options) => {
    ctx.controller.abort('take-over');

    // Keep the screenshot in flight beyond the three seconds given to an aborted open.
    await page.evaluate('new Promise(resolve => setTimeout(resolve, 3300))');

    const picture = await screenshot(options);

    order.push('picture');

    return picture;
  });

  await ctx.open('/ready');

  order.push('turn ended');

  expect(order).toStrictEqual(['picture', 'turn ended']);
});

test('it drops a navigation that never committed', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/waiting');

  await ctx.arrived.promise;

  ctx.controller.abort('take-over');

  const answer = await opening;

  ctx.response.resolve(new Response('late'));

  expect(answer.kind).toBe('stopped');
  expect(ctx.state.tabs.size).toBe(0);
  expect(ctx.site.readLines()).toHaveLength(1);
});

test('it closes an unfinished tab on an ordinary abort', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/');

  await ctx.arrived.promise;

  ctx.controller.abort();

  const answer = await opening;

  ctx.response.resolve(new Response('late'));

  expect(answer.kind).toBe('stopped');
  expect(ctx.state.tabs.size).toBe(0);
});

test('it closes a redirect that the host has not checked on take-over', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/redirect');

  await ctx.arrived.promise;

  ctx.controller.abort('take-over');

  const answer = await opening;

  ctx.response.resolve(new Response('late'));

  expect(answer).toMatchObject({ kind: 'stopped', mayHaveActed: false });
  expect(ctx.state.tabs.size).toBe(0);
});

test('it leaves the shop open for a take-over while waiting for the page to settle', async () => {
  const ctx = await setupTest();

  const opening = ctx.open('/');

  await ctx.arrived.promise;

  ctx.controller.abort('take-over');

  const answer = await opening;

  ctx.response.resolve(new Response('late'));

  const title = await ctx.state.tabs.get('t1')?.page.title();

  expect(answer).toMatchObject({ kind: 'stopped', mayHaveActed: true });
  expect(title).toBe('Shop');
  expect(ctx.site.readLines()).toHaveLength(2);
});
