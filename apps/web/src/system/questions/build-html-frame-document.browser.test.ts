import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';

// Each row's HTML names the test server as ORIGIN.
test.each([
  ['an image', '<img src="ORIGIN/hit">'],
  ['a script', `<script>fetch('ORIGIN/hit')</script>`],
  ['a stylesheet', '<link rel="stylesheet" href="ORIGIN/hit">'],
  ['a prefetch', '<link rel="prefetch" href="ORIGIN/hit">'],
  ['a meta refresh', '<meta http-equiv="refresh" content="0;url=ORIGIN/hit">'],
  [
    'a form a script sends',
    '<form action="ORIGIN/hit"><input name="q" value="x"></form><script>document.forms[0].submit()</script>',
  ],
  ['a nested frame', '<iframe src="ORIGIN/hit"></iframe>'],
])('it reaches the test server through %s when the HTML is not framed', async (_name, html) => {
  const ctx = await setupTest();

  ctx.setHTML(html);

  // view.navigate resolves only after it reads document.title at load, and Chrome rejects that read
  // when the page has navigated itself away by then, as a meta refresh or a sent form does.
  // Page.navigate answers once the load starts, so nothing reads the page while it moves.
  await ctx.view.cdp('Page.navigate', { url: `${ctx.origin}/bare` });

  await waitFor(
    () => {
      expect(ctx.requests).toStrictEqual(['/hit']);
    },
    { label: 'the bare page reaches the test server' },
  );
});

// A link covers the whole page, so the click at (200, 150) lands on it.
test.each([
  [
    'a link',
    '<a href="ORIGIN/hit" style="position:fixed;inset:0;display:block;background:#eee">Open</a>',
  ],
  [
    'a link to the top page',
    '<a href="ORIGIN/hit" target="_top" style="position:fixed;inset:0;display:block;background:#eee">Open</a>',
  ],
])('it reaches the test server through %s when the HTML is not framed', async (_name, html) => {
  const ctx = await setupTest();

  ctx.setHTML(html);

  await ctx.view.navigate(`${ctx.origin}/bare`);
  await ctx.view.click(200, 150);

  await waitFor(
    () => {
      expect(ctx.requests).toStrictEqual(['/hit']);
    },
    { label: 'the bare page reaches the test server' },
  );
});

// The card's load waits for the frames' own loads, so the sentinel the page sends after it reaches
// the server after any request the HTML makes while it loads.
test.each([
  ['an image', '<img src="ORIGIN/hit">'],
  ['a script', `<script>fetch('ORIGIN/hit')</script>`],
  ['a stylesheet', '<link rel="stylesheet" href="ORIGIN/hit">'],
  ['a prefetch', '<link rel="prefetch" href="ORIGIN/hit">'],
  ['a meta refresh', '<meta http-equiv="refresh" content="0;url=ORIGIN/hit">'],
  [
    'a form a script sends',
    '<form action="ORIGIN/hit"><input name="q" value="x"></form><script>document.forms[0].submit()</script>',
  ],
  ['a nested frame', '<iframe src="ORIGIN/hit"></iframe>'],
])('it loads nothing and stays on the page for %s in a card frame', async (_name, html) => {
  const ctx = await setupTest();

  ctx.setHTML(html);

  await ctx.view.navigate(`${ctx.origin}/card`);

  const href: unknown = await ctx.view.evaluate(`fetch('/sentinel').then(() => location.href)`);

  expect({ requests: ctx.requests, href }).toStrictEqual({
    requests: ['/sentinel'],
    href: `${ctx.origin}/card`,
  });
});

// A link covers the whole frame, so the click at (200, 150) lands on it.
test.each([
  [
    'a link',
    '<a href="ORIGIN/hit" style="position:fixed;inset:0;display:block;background:#eee">Open</a>',
  ],
  [
    'a link to the top page',
    '<a href="ORIGIN/hit" target="_top" style="position:fixed;inset:0;display:block;background:#eee">Open</a>',
  ],
])('it loads nothing and stays on the page for %s in a card frame', async (_name, html) => {
  const ctx = await setupTest();

  ctx.setHTML(html);

  await ctx.view.navigate(`${ctx.origin}/card`);

  // A frame takes clicks only once Chrome has drawn it.
  await ctx.view.evaluate(
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))))',
  );

  await ctx.view.click(200, 150);

  const href: unknown = await ctx.view.evaluate(`fetch('/sentinel').then(() => location.href)`);

  expect({ requests: ctx.requests, href }).toStrictEqual({
    requests: ['/sentinel'],
    href: `${ctx.origin}/card`,
  });
});

async function setupTest() {
  const state: { requests: string[]; pages: Record<string, string> } = {
    requests: [],
    pages: {},
  };

  const answerRequest = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    const page = state.pages[path];

    if (page !== undefined) {
      return new Response(page, { headers: { 'content-type': 'text/html' } });
    }

    if (path !== '/favicon.ico') {
      state.requests.push(path);
    }

    return new Response('', { headers: { 'content-type': 'text/plain' } });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const origin = server.url.origin;

  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  return {
    origin,
    view,

    // Serves the HTML bare, and inside the frame a card puts it in, as the card's own line does.
    setHTML: (html: string) => {
      const hostile = html.replaceAll('ORIGIN', origin);

      const framed = buildHTMLFrameDocument(hostile)
        .replaceAll('&', '&amp;')
        .replaceAll('"', '&quot;');

      state.pages = {
        '/bare': hostile,
        '/card': `<iframe sandbox="" referrerpolicy="no-referrer" title="As it will look" style="position:absolute;left:0;top:0;width:600px;height:400px;border:0" srcdoc="${framed}"></iframe>`,
      };
    },

    // Each path the pages request from the test server, in the order the server sees them.
    get requests() {
      return [...state.requests];
    },
  };
}
