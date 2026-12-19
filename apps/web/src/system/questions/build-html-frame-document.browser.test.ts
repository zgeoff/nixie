import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';

test('it loads what hostile HTML asks for when the HTML is not framed', async () => {
  const ctx = setupTest();

  await ctx.view.navigate(`${ctx.origin}/bare`);

  await waitFor(
    () => {
      expect(ctx.hits).toIncludeAllMembers(['/css', '/img', '/script', '/form']);
    },
    { label: 'the bare page loads what it asks for' },
  );
});

test('it loads nothing, runs nothing and stays on the page for hostile HTML in a card frame', async () => {
  const ctx = setupTest();

  await ctx.view.navigate(`${ctx.origin}/card`);

  await waitFor(
    async () => {
      const readyState: unknown = await ctx.view.evaluate('document.readyState');

      expect(readyState).toBe('complete');
    },
    { label: 'the card page loads' },
  );

  await ctx.view.click(200, 150);
  await ctx.view.evaluate(`fetch('/sentinel').then(() => 'sent')`);

  await waitFor(
    () => {
      expect(ctx.sentinels).toBe(1);
    },
    { label: 'the page reaches the test server after the click' },
  );

  const href: unknown = await ctx.view.evaluate('location.href');

  expect({ hits: ctx.hits, href }).toStrictEqual({
    hits: [],
    href: `${ctx.origin}/card`,
  });
});

function setupTest() {
  const state: { hits: string[]; sentinels: number; pages: Record<string, string> } = {
    hits: [],
    sentinels: 0,
    pages: {},
  };

  const answerRequest = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    const page = state.pages[path];

    if (page !== undefined) {
      return new Response(page, { headers: { 'content-type': 'text/html' } });
    }

    if (path === '/sentinel') {
      state.sentinels += 1;
    } else if (path !== '/favicon.ico') {
      state.hits.push(path);
    }

    return new Response('', { headers: { 'content-type': 'text/plain' } });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const origin = server.url.origin;

  const hostile = [
    `<link rel="stylesheet" href="${origin}/css">`,
    `<link rel="prefetch" href="${origin}/prefetch">`,
    `<meta http-equiv="refresh" content="0;url=${origin}/refresh">`,
    `<img src="${origin}/img">`,
    `<script>fetch('${origin}/script')</script>`,
    `<form action="${origin}/form"><input name="q" value="x"></form>`,
    '<script>document.forms[0].submit()</script>',
    `<iframe src="${origin}/frame"></iframe>`,
    `<a href="${origin}/link" target="_top" style="position:fixed;inset:0;display:block">Open</a>`,
  ].join('');

  const framed = buildHTMLFrameDocument(hostile).replaceAll('&', '&amp;').replaceAll('"', '&quot;');

  state.pages = {
    '/bare': hostile,
    '/card': `<iframe sandbox="" referrerpolicy="no-referrer" title="As it will look" style="position:absolute;left:0;top:0;width:600px;height:400px;border:0" srcdoc="${framed}"></iframe>`,
  };

  const view = new Bun.WebView({ backend: 'chrome', width: 800, height: 600 });

  onTestFinished(() => {
    view.close();
  });

  return {
    origin,
    view,
    get hits() {
      return [...state.hits];
    },
    get sentinels() {
      return state.sentinels;
    },
  };
}
