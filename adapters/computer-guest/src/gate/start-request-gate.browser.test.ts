import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import { launchBrowser } from '../browser/launch-browser.ts';
import { OWN_ACCOUNT } from '../shell/terminal-account.ts';
import type { ScannedRequest } from '../test-utils/start-test-proxy.ts';
import { startTestProxy } from '../test-utils/start-test-proxy.ts';
import type { TestPages } from '../test-utils/start-test-site.ts';
import { startTestSite } from '../test-utils/start-test-site.ts';
import { makeLeavingScan } from './make-leaving-scan.ts';
import type { GateOptions } from './types.ts';

interface SetupOptions extends Partial<GateOptions> {
  readonly pages: TestPages;
  readonly readRule?: (request: ScannedRequest) => string | null | Promise<string | null>;
}

async function setupTest(options: SetupOptions) {
  const profile = await mkdtemp(join(tmpdir(), 'request-gate-'));

  onTestFinished(() => rm(profile, { recursive: true, force: true }));

  const site = await startTestSite({ '/': '<p>ready', ...options.pages });
  const proxy = await startTestProxy(options.readRule);

  const launched = await launchBrowser({
    profile,
    proxyPort: proxy.port,
    account: OWN_ACCOUNT,
    timeZone: 'UTC',
    locale: null,
    display: null,
    scan: options.scan ?? makeLeavingScan(proxy.port),
    hasTypedValue: options.hasTypedValue ?? (() => false),
    checkRequest: options.checkRequest ?? (() => Promise.resolve(null)),
    log: () => {},
    extraArgs: ['--ignore-certificate-errors'],
  });

  onTestFinished(() => launched.context.close());

  const page = await launched.context.newPage();

  return {
    ...launched,
    page,
    proxy,
    site,
    shop: `https://shop.example:${String(site.port)}`,
  };
}

test('it scans exactly what arrives, with the cookies and after a redirect', async () => {
  const ctx = await setupTest({
    pages: {
      '/start': (_, port) =>
        new Response(null, {
          status: 302,
          headers: {
            Location: `https://other.example:${String(port)}/landed?from=start`,
            'Set-Cookie': 'step=one; Path=/',
          },
        }),
      '/landed': '<p>landed',
    },
  });

  await ctx.page.goto(`${ctx.shop}/start`);
  await ctx.page.goto(`${ctx.shop}/?again`);

  const scanned = ctx.proxy.scanned.map((request) => ({
    url: request.url,
    cookie: /^cookie: (?<value>.*)$/imu.exec(request.headers)?.groups?.['value'] ?? null,
  }));

  const arrived = ctx.site.arrived.map((request) => ({
    url: request.url,
    cookie: request.headers['cookie'] ?? null,
  }));

  expect({ scanned, cookies: arrived.map((request) => request.cookie) }).toStrictEqual({
    scanned: arrived,
    cookies: [null, null, 'step=one'],
  });
});

test('it never sends a redirect that the scan refuses', async () => {
  const ctx = await setupTest({
    readRule: (request) => (request.url.includes('known-value') ? 'known-value' : null),
    pages: {
      '/start': (_, port) =>
        Response.redirect(`https://other.example:${String(port)}/landed?known-value`),
      '/landed': '<p>landed',
    },
  });

  await expect(ctx.page.goto(`${ctx.shop}/start`)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/u);

  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/start']);
});

test('it keeps in a value in the body of a posted form, and in a script request', async () => {
  const ctx = await setupTest({
    readRule: (request) => (request.body.includes('known-value') ? 'known-value' : null),
    pages: {},
  });

  await ctx.page.goto(ctx.shop);

  const outcomes: unknown = await ctx.page.evaluate(`(async () => {
    const post = (body) => fetch('/post', { method: 'POST', body }).then(() => 'sent', () => 'kept in');
    return [await post('known-value'), await post('hello')];
  })()`);

  expect({ outcomes, arrived: ctx.site.readLines() }).toStrictEqual({
    outcomes: ['kept in', 'sent'],
    arrived: ['GET shop.example/', 'POST shop.example/post'],
  });
});

test('it scans the first request of a tab that a page opens', async () => {
  const ctx = await setupTest({
    readRule: (request) => (request.url.includes('known-value') ? 'known-value' : null),
    pages: {},
  });

  await ctx.page.goto(ctx.shop);

  const opened = ctx.context.waitForEvent('page');

  await ctx.page.evaluate("void window.open('/popup?known-value')");

  await opened;

  await waitFor(() => {
    expect(ctx.proxy.scanned.at(-1)?.url).toEndWith('/popup?known-value');
  });

  await ctx.page.evaluate("fetch('/after').then(() => null)");

  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/', 'GET shop.example/after']);
});

test('it sends no cookie that a page set after the scan read the request', async () => {
  const ctx = await setupTest({
    pages: {},
    readRule: async (request) => {
      if (request.url.endsWith('/held')) {
        await ctx.context.addCookies([{ name: 'late', value: 'unscanned', url: ctx.shop }]);
      }

      return null;
    },
  });

  await ctx.page.goto(ctx.shop);
  await ctx.page.evaluate("fetch('/held').then(() => null)");
  await ctx.context.addCookies([{ name: 'early', value: 'one', url: ctx.shop }]);
  await ctx.page.evaluate("fetch('/held').then(() => null)");

  expect(ctx.site.arrived.map((request) => request.headers['cookie'] ?? '')).toStrictEqual([
    '',
    '',
    'late=unscanned; early=one',
  ]);
});

test('it takes the cookies of one site to no other site on a redirect', async () => {
  const ctx = await setupTest({
    pages: {
      '/go': (_, port) => Response.redirect(`https://other.example:${String(port)}/landed`),
      '/landed': (request) =>
        new Response('ok', {
          headers: { 'Access-Control-Allow-Origin': request.headers.get('origin') ?? '*' },
        }),
    },
  });

  await ctx.page.goto(ctx.shop);
  await ctx.context.addCookies([{ name: 'cart', value: 'c1', url: ctx.shop }]);
  await ctx.page.evaluate("fetch('/go').then(() => null)");

  expect(
    ctx.site.arrived.map((request) => [request.line, request.headers['cookie'] ?? null]),
  ).toStrictEqual([
    ['GET shop.example/', null],
    ['GET shop.example/go', 'cart=c1'],
    ['GET other.example/landed', null],
  ]);
});

test('it answers no password prompt', async () => {
  const ctx = await setupTest({
    pages: {
      '/private': () =>
        new Response('sign in', {
          status: 401,
          headers: { 'WWW-Authenticate': 'Basic realm="shop"' },
        }),
    },
  });

  const response = await ctx.page.goto(`${ctx.shop}/private`);

  expect({ status: response?.status(), arrived: ctx.site.readLines() }).toStrictEqual({
    status: 401,
    arrived: ['GET shop.example/private'],
  });
});

test('it opens no WebSocket from a page or a worker', async () => {
  const ctx = await setupTest({ pages: {} });

  await ctx.page.goto(ctx.shop);

  const outcomes: unknown = await ctx.page.evaluate(`(() => {
    const source = "const s = new WebSocket('wss://" + location.host + "/socket'); s.onopen = () => done('open'); s.onerror = () => done('refused');";
    const worker = new Worker(URL.createObjectURL(new Blob(['const done = postMessage.bind(self);' + source])));
    return Promise.all([
      new Promise((done) => eval(source)),
      new Promise((done) => { worker.onmessage = (event) => done(event.data); }),
    ]);
  })()`);

  expect({ outcomes, arrived: ctx.site.readLines() }).toStrictEqual({
    outcomes: ['refused', 'refused'],
    arrived: ['GET shop.example/'],
  });
});

test('it keeps in a form that posts to another origin, and says so for its frame', async () => {
  const ctx = await setupTest({ pages: {} });

  await ctx.page.goto(ctx.shop);

  await ctx.page.evaluate(`(() => {
    document.body.innerHTML = '<form method="post" action="https://other.example:${String(ctx.site.port)}/take"><input name="a" value="b"></form>';
    document.forms[0].submit();
  })()`);

  const session = await ctx.context.newCDPSession(ctx.page);
  const tree = await session.send('Page.getFrameTree');

  await waitFor(() => {
    expect(ctx.gate.takeRefusal(tree.frameTree.frame.id)).toBe('posts-elsewhere');
  });

  expect(ctx.site.readLines()).toStrictEqual(['GET shop.example/']);
});

test('it asks nixie about each request while a typed value is on a page', async () => {
  const asked: string[] = [];
  const held = { hasValue: false };

  const ctx = await setupTest({
    pages: {},
    hasTypedValue: () => held.hasValue,
    checkRequest: (request) => {
      asked.push(`${new URL(request.url).pathname} ${request.text.split('\r\n\r\n')[1] ?? ''}`);

      const refusal = request.text.includes('moss') ? 'it holds the password' : null;

      return Promise.resolve(refusal);
    },
  });

  await ctx.page.goto(ctx.shop);

  held.hasValue = true;

  const outcomes: unknown = await ctx.page.evaluate(`(async () => {
    const post = (body) => fetch('/post', { method: 'POST', body }).then(() => 'sent', () => 'kept in');
    return [await post('fern'), await post('moss')];
  })()`);

  expect({ asked, outcomes, arrived: ctx.site.readLines() }).toStrictEqual({
    asked: ['/post fern', '/post moss'],
    outcomes: ['sent', 'kept in'],
    arrived: ['GET shop.example/', 'POST shop.example/post'],
  });
});

test('it leaves a plain request to the proxy, which reads it itself', async () => {
  const ctx = await setupTest({ pages: {} });

  const address = `http://shop.example:${String(ctx.site.plainPort)}/`;

  await ctx.page.goto(address);

  expect({ scanned: ctx.proxy.scanned, opened: ctx.proxy.opened.includes(address) }).toStrictEqual({
    scanned: [],
    opened: true,
  });
});

test('it scans a request of a hidden frame, with a header that the frame set and its origin', async () => {
  const ctx = await setupTest({
    readRule: (request) => (request.headers.includes('known-value') ? 'known-value' : null),
    pages: {
      '/post': 'ok',
      '/': `<iframe style="display: none" srcdoc="<script>
        fetch('/post', { method: 'POST', body: 'plain' });
        fetch('/post', { method: 'POST', headers: { 'X-Note': 'known-value' }, body: 'held' });
      </script>"></iframe>`,
    },
  });

  await ctx.page.goto(ctx.shop);

  await waitFor(() => {
    const posts = ctx.proxy.scanned.filter((request) => request.url.endsWith('/post'));

    expect(posts.map((request) => request.body).toSorted()).toStrictEqual(['held', 'plain']);

    expect(posts).toSatisfyAll((request: ScannedRequest) =>
      request.headers.toLowerCase().includes(`origin: ${ctx.shop}`),
    );
  });

  await waitFor(() => {
    expect(ctx.site.arrived.map((request) => request.body)).toStrictEqual(['', 'plain']);
  });
});
