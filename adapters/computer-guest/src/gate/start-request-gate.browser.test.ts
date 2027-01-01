import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { $ } from 'bun';
import { launchBrowser } from '../browser/launch-browser.ts';
import { buildCallScript } from '../test-utils/build-call-script.ts';
import { OWN_ACCOUNT } from '../test-utils/own-account.ts';
import type { ScanAnswer, ScannedRequest } from '../test-utils/start-test-proxy.ts';
import { startTestProxy } from '../test-utils/start-test-proxy.ts';
import type { TestPages } from '../test-utils/start-test-site.ts';
import { startTestSite } from '../test-utils/start-test-site.ts';
import { makeLeavingScan } from './make-leaving-scan.ts';
import type { GateOptions } from './types.ts';

interface SetupOptions extends Partial<GateOptions> {
  readonly pages: TestPages;
  readonly readRule?: (request: ScannedRequest) => ScanAnswer | Promise<ScanAnswer>;
}

async function setupTest(options: SetupOptions) {
  const profile = await mkdtemp(join(tmpdir(), 'request-gate-'));

  registerTestCleanup(() => rm(profile, { recursive: true, force: true }));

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

  registerTestCleanup(() => launched.context.close());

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

test('it scans text fields beside a file and forwards an upload that passes the scan', async () => {
  const ctx = await setupTest({
    readRule: (request) => (request.body.includes('purple-finch') ? 'kept-value' : null),
    pages: {
      '/upload': '<form><input name="note"><input type="file" name="catalogue"></form>',
      '/receive': '<p>received',
    },
  });

  await ctx.page.goto(`${ctx.shop}/upload`);

  await ctx.page.locator('input[type=file]').setInputFiles({
    name: 'catalogue.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Clay pots'),
  });

  const outcomes: unknown = await ctx.page.evaluate(`(async () => {
    const send = (note) => {
      const body = new FormData(document.querySelector('form'));
      body.set('note', note);
      return fetch('/receive', { method: 'POST', body }).then(
        (response) => response.text(),
        () => 'kept in',
      );
    };
    return [await send('purple-finch'), await send('spring stock')];
  })()`);

  expect({
    outcomes,
    uploads: ctx.site.arrived
      .filter((request) => request.line === 'POST shop.example/receive')
      .map((request) => request.body),
  }).toStrictEqual({
    outcomes: ['kept in', '<p>received'],
    uploads: [expect.stringMatching(/spring stock.*filename="catalogue\.txt".*Clay pots/su)],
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

test.each([
  { title: 'a tag', address: '/tagged' },
  { title: 'a header', address: '/headed' },
])('it loads no page ahead that $title names in speculation rules', async (row) => {
  const rules = JSON.stringify({
    prefetch: [{ urls: ['/fetched'], eagerness: 'immediate' }],
    prerender: [{ urls: ['/rendered'], eagerness: 'immediate' }],
  });

  const ctx = await setupTest({
    pages: {
      '/tagged': `<p>tagged<script type="speculationrules">${rules}</script>`,
      '/headed': () =>
        new Response('<p>headed', {
          headers: { 'Content-Type': 'text/html', 'Speculation-Rules': '"/rules"' },
        }),
      '/rules': () =>
        new Response(rules, { headers: { 'Content-Type': 'application/speculationrules+json' } }),
      '/fetched': '<p>fetched',
      '/rendered': '<p>rendered',
    },
  });

  const session = await ctx.context.newCDPSession(ctx.page);

  const ended: string[] = [];

  session.on('Preload.prefetchStatusUpdated', (attempt) => {
    ended.push(`${new URL(attempt.prefetchUrl).pathname} ${attempt.status}`);
  });

  session.on('Preload.prerenderStatusUpdated', (attempt) => {
    ended.push(`${new URL(attempt.key.url).pathname} ${attempt.status}`);
  });

  await session.send('Preload.enable');
  await ctx.page.goto(`${ctx.shop}${row.address}`);

  await waitFor(() => {
    expect(ended).toIncludeAllMembers(['/fetched Failure', '/rendered Failure']);
  });

  expect(ctx.site.readLines()).not.toIncludeAnyMembers([
    'GET shop.example/fetched',
    'GET shop.example/rendered',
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

test('it opens WebSockets from a page and a worker through the proxy', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'gate-websocket-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const key = join(folder, 'key.pem');
  const cert = join(folder, 'cert.pem');

  await $`openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout ${key} -out ${cert} -days 1 -subj /CN=socket.example`.quiet();

  const socketSite = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch: (request, server) =>
      server.upgrade(request) ? undefined : new Response(null, { status: 400 }),
    websocket: {
      message: (socket, message) => {
        socket.send(message);
      },
    },
  });

  registerTestCleanup(() => socketSite.stop(true));

  const ctx = await setupTest({ pages: {} });

  await ctx.page.goto(ctx.shop);

  const host = `socket.example:${String(socketSite.port)}`;

  const outcomes: unknown = await ctx.page.evaluate(`(() => {
    const source = ${JSON.stringify(`
      const socket = new WebSocket('wss://${host}/echo');
      socket.onopen = () => socket.send(message);
      socket.onmessage = (event) => {
        socket.close();
        done(event.data);
      };
      socket.onerror = () => done('refused');
    `)};
    return Promise.all([
      new Promise((done) => {
        const message = 'from the page';
        eval(source);
      }),
      new Promise((done) => {
        const worker = new Worker(URL.createObjectURL(new Blob([
          "const message = 'from the worker'; const done = postMessage.bind(self);",
          source,
        ])));
        worker.onmessage = (event) => {
          worker.terminate();
          done(event.data);
        };
      }),
    ]);
  })()`);

  const tunnels = ctx.proxy.opened.filter((target) => target === host);

  expect({ outcomes, tunnels }).toStrictEqual({
    outcomes: ['from the page', 'from the worker'],
    tunnels: [host, host],
  });
});

test.each([
  { title: 'the page itself', script: 'startCall(window)' },
  { title: 'a blank frame', script: "startCall(addFrame('about:blank').contentWindow)" },
  {
    title: 'a sandboxed frame that the page wrote',
    script: "addFrame('', { sandbox: 'allow-scripts', srcdoc: callPage })",
  },
  {
    title: 'a frame at a blob address',
    script: "addFrame(URL.createObjectURL(new Blob([callPage], { type: 'text/html' })))",
  },
  {
    title: 'a frame at a data address',
    script: "addFrame('data:text/html,' + encodeURIComponent(callPage))",
  },
  {
    title: 'a frame of another site',
    script: "addFrame('https://other.example:' + location.port + '/call')",
  },
  {
    title: 'an embedded object',
    script:
      "document.body.append(Object.assign(document.createElement('object'), { data: '/call' }))",
  },
  { title: 'a blank new tab', script: "startCall(open(''))" },
  { title: 'a new tab with no opener', script: "open('/call', '_blank', 'noopener')" },
])('it opens no call to a relay from $title, over TCP or TLS', async (row) => {
  const held = { hasValue: false };

  const ctx = await setupTest({
    hasTypedValue: () => held.hasValue,
    pages: {
      // the site allows its own calls
      '/call': () =>
        new Response('<script src="/call.js"></script><script>startCall(window)</script>', {
          headers: {
            'Content-Type': 'text/html',
            'Connection-Allowlist': '("*://*:*/*");webrtc=allow',
          },
        }),
      '/call.js': (_, port) =>
        new Response(buildCallScript(port), {
          headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' },
        }),
      '/done': 'ok',
    },
  });

  await ctx.page.goto(ctx.shop);
  await ctx.page.addScriptTag({ url: '/call.js' });

  held.hasValue = true;

  await ctx.page.evaluate(`void (${row.script})`);

  await waitFor(() => {
    expect(ctx.site.readLines()).toContain('GET shop.example/done');
  });

  expect(ctx.proxy.opened).toSatisfyAll((target: string) => !target.startsWith('relay.example'));
});

test('it keeps every other header of a page, its cookies and the name of its file', async () => {
  const ctx = await setupTest({
    pages: {
      '/page': () =>
        new Response('<p>page', {
          headers: [
            ['Content-Type', 'text/html; charset=utf-8'],
            ['Set-Cookie', 'one=1; Path=/; HttpOnly'],
            ['Set-Cookie', 'two=2; Path=/'],
            ['X-Note', 'fern'],
          ],
        }),
      '/file': () =>
        new Response('file', {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${Buffer.from('報告.pdf').toString('latin1')}"`,
          },
        }),
    },
  });

  const response = await ctx.page.goto(`${ctx.shop}/page`);
  const cookies = await ctx.context.cookies();

  const downloading = ctx.page.waitForEvent('download');

  await ctx.page.evaluate("location.href = '/file'");

  const download = await downloading;

  expect({
    note: response?.headers()['x-note'],
    cookies: cookies.map((cookie) => `${cookie.name}=${cookie.value} ${String(cookie.httpOnly)}`),
    file: download.suggestedFilename(),
  }).toStrictEqual({ note: 'fern', cookies: ['one=1 true', 'two=2 false'], file: '報告.pdf' });
});

test('it leaves the requests of a page alone after a redirect to another site', async () => {
  const ctx = await setupTest({
    pages: {
      '/go': (_, port) => Response.redirect(`https://other.example:${String(port)}/landed?a=1`),
      '/landed': () => new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } }),
    },
  });

  await ctx.page.goto(ctx.shop);

  const outcomes: unknown = await ctx.page.evaluate(`Promise.all(
    ['/go', 'data:,a', URL.createObjectURL(new Blob(['a']))]
      .map((url) => fetch(url).then(() => 'answered', () => 'failed')),
  )`);

  expect(outcomes).toStrictEqual(['answered', 'answered', 'answered']);
});

test.each([
  { title: 'the tab', target: '_self' },
  { title: 'a frame', target: 'inner' },
])('it lets a page post a form to another site into $title, once scanned', async (row) => {
  const ctx = await setupTest({
    pages: { '/take': 'taken' },
    readRule: (request) => (request.body.includes('known-value') ? 'known-value' : null),
  });

  const postForm = async (value: string): Promise<void> => {
    const page = await ctx.context.newPage();

    await page.goto(ctx.shop);

    await page.evaluate(`(() => {
      document.body.innerHTML = '<iframe name="inner"></iframe><form method="post" target="${row.target}" action="https://other.example:${String(ctx.site.port)}/take"><input name="note" value="${value}"></form>';
      document.forms[0].submit();
    })()`);
  };

  await postForm('fern');

  await waitFor(() => {
    expect(ctx.site.readLines()).toContain('POST other.example/take');
  });

  const keptIn = ctx.context.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/take'),
  );

  await postForm('known-value');
  await keptIn;

  const scanned = ctx.proxy.scanned.filter((request) => request.url.endsWith('/take'));
  const arrived = ctx.site.arrived.filter((request) => request.url.endsWith('/take'));

  expect({
    scanned: scanned.map((request) => request.body),
    arrived: arrived.map((request) => request.body),
  }).toStrictEqual({ scanned: ['note=fern', 'note=known-value'], arrived: ['note=fern'] });
});

test('it asks nixie about each request while a typed value is on a page', async () => {
  const asked: string[] = [];
  const held = { hasValue: false };

  const ctx = await setupTest({
    pages: {},
    hasTypedValue: () => held.hasValue,
    checkRequest: (request) => {
      // the browser asks for a site's icon of its own accord
      if (!request.url.endsWith('/favicon.ico')) {
        asked.push(`${new URL(request.url).pathname} ${request.text.split('\r\n\r\n')[1] ?? ''}`);
      }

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

test('it loads parallel assets after dropped scans and keeps a refused asset in', async () => {
  const dropped = new Set<string>();

  let attempts = 0;
  let refusals = 0;

  const ctx = await setupTest({
    pages: { '/asset': 'loaded' },
    readRule: (request) => {
      const url = request.url;

      if (url.endsWith('/asset?blocked')) {
        refusals += 1;

        return refusals === 1 ? 'known-value' : null;
      }

      if (url.endsWith('/asset?0')) {
        attempts += 1;

        return attempts <= 7 ? { drop: 'headers' } : null;
      }

      if (url.includes('/asset?') && !dropped.has(url)) {
        dropped.add(url);

        return { drop: 'body' };
      }

      return null;
    },
  });

  await ctx.page.goto(ctx.shop);

  const results: unknown = await ctx.page.evaluate(`Promise.all(
    [...Array(12).keys(), 'blocked'].map(async key => {
      try {
        return await (await fetch('/asset?' + key)).text()
      } catch {
        return 'blocked'
      }
    })
  )`);

  expect({ results, refusals, attempts, dropped: dropped.size }).toStrictEqual({
    results: [...Array.from({ length: 12 }, () => 'loaded'), 'blocked'],
    refusals: 1,
    attempts: 8,
    dropped: 11,
  });
});
