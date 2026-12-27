import { expect, test } from 'bun:test';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';

async function setupTest() {
  const arrived = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();

  const browser = await startTestBrowser({
    pages: {
      '/': '<title>Shop</title><script>fetch("/waiting")</script>',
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

  expect(answer.kind).toBe('stopped');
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

  expect(answer.kind).toBe('stopped');
  expect(title).toBe('Shop');
  expect(ctx.site.readLines()).toHaveLength(2);
});
