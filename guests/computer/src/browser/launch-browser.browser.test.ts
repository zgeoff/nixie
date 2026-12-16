import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readlink, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCheckingProxy } from '@heynixie/egress/address';
import { readProcessArgs } from '../test-utils/read-process-args';
import { startXvfb } from '../test-utils/start-xvfb';
import { launchBrowser } from './launch-browser';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'launch-browser-'));

  const key = join(folder, 'key.pem');
  const cert = join(folder, 'cert.pem');

  const generated = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${key} -out ${cert} -days 1 -subj /CN=pages.test`.split(
      ' ',
    ),
    { stdout: 'ignore', stderr: 'ignore' },
  );

  expect(generated.exitCode).toBe(0);

  const received: { header: string | null; body: string }[] = [];

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    routes: {
      '/': new Response('<html><body>ready</body></html>', {
        headers: { 'Content-Type': 'text/html' },
      }),
      '/note': new Response('ok'),
      '/up': {
        POST: async (request) => {
          received.push({ header: request.headers.get('x-note'), body: await request.text() });

          return new Response('ok');
        },
      },
    },
  });

  const scannedTexts: string[] = [];
  const scannedCookies: string[] = [];

  const gate = {
    scan: (url: string) =>
      url.includes('url-secret') ? Promise.reject(new Error('refused')) : Promise.resolve(),
    scanText: (text: string) => {
      scannedTexts.push(text);

      return text.includes('synthetic-secret')
        ? Promise.reject(new Error('refused'))
        : Promise.resolve();
    },
    scanCookies: (text: string) => {
      scannedCookies.push(text);

      return text.includes('synthetic-secret')
        ? Promise.reject(new Error('refused'))
        : Promise.resolve();
    },
  };

  const proxy = await startCheckingProxy({
    checkAddress: () => true,
    resolveHost: () => Promise.resolve(['127.0.0.1']),
    scanURL: gate.scan,
    scanText: gate.scanText,
    canTunnel: true,
  });

  const home = join(folder, 'browser');

  const state = await launchBrowser({
    home,
    proxyPort: proxy.port,
    gate,
    timeZone: 'Pacific/Auckland',
    locale: 'en-NZ',
    isHeadless: true,
  });

  onTestFinished(async () => {
    await state.context.close();
    await proxy.stop();
    await site.stop(true);

    await rm(folder, { recursive: true, force: true });
  });

  const page = await state.context.newPage();
  const cdp = await state.context.newCDPSession(page);

  await cdp.send('Security.setIgnoreCertificateErrors', { ignore: true });
  await page.goto(`https://pages.test:${String(site.port)}/`);

  return { home, page, received, scannedTexts, scannedCookies };
}

test('it stops an HTTPS request that carries a secret in a header and a body', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.page.evaluate(() =>
    fetch('/up', {
      method: 'POST',
      headers: { 'X-Note': 'synthetic-secret' },
      body: 'synthetic-secret',
    })
      .then(() => 'sent')
      .catch(() => 'blocked'),
  );

  expect({ outcome, received: ctx.received }).toStrictEqual({ outcome: 'blocked', received: [] });
});

test('it scans the headers and body of an HTTPS request that passes', async () => {
  const ctx = await setupTest();

  await ctx.page.evaluate(() =>
    fetch('/up', { method: 'POST', headers: { 'X-Note': 'hello' }, body: 'plain body' }),
  );

  expect(ctx.received).toStrictEqual([{ header: 'hello', body: 'plain body' }]);
  expect(ctx.scannedTexts).toSatisfyAny((text: string) => text.endsWith('\n\nplain body'));
});

test('it sends the Cookie header to the cookie scan and leaves it out of the request text', async () => {
  const ctx = await setupTest();

  await ctx.page.context().addCookies([{ name: 'cart', value: 'c1', url: ctx.page.url() }]);
  await ctx.page.evaluate(() => fetch('/up', { method: 'POST', body: 'plain body' }));

  const upTexts = ctx.scannedTexts.filter((text) => text.startsWith('POST '));

  expect({
    upTextCount: upTexts.length,
    isCookieInText: upTexts.some((text) => text.includes('cart=c1')),
    isCookieScanned: ctx.scannedCookies.includes('cookie: cart=c1'),
  }).toStrictEqual({ upTextCount: 1, isCookieInText: false, isCookieScanned: true });
});

test('it stops a request whose Cookie header the cookie scan refuses', async () => {
  const ctx = await setupTest();

  await ctx.page
    .context()
    .addCookies([{ name: 'note', value: 'synthetic-secret', url: ctx.page.url() }]);

  const outcome = await ctx.page.evaluate(() =>
    fetch('/up', { method: 'POST', body: 'plain body' })
      .then(() => 'sent')
      .catch(() => 'blocked'),
  );

  expect({ outcome, received: ctx.received }).toStrictEqual({ outcome: 'blocked', received: [] });
});

test('it scans a request that a hidden frame of the page sends with the origin header of that frame', async () => {
  const ctx = await setupTest();

  await ctx.page.evaluate(`(async () => {
    const frame = document.createElement('iframe');

    frame.style.display = 'none';
    frame.setAttribute('src', '/');
    document.body.append(frame);

    await new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    await frame.contentWindow.fetch('/up', { method: 'POST', body: 'from the hidden frame' });
  })()`);

  const origin = new URL(ctx.page.url()).origin;

  expect(ctx.scannedTexts).toSatisfyAny(
    (text: string) =>
      text.startsWith('POST ') &&
      text.includes(`origin: ${origin}`) &&
      text.endsWith('\n\nfrom the hidden frame'),
  );
});

test('it stops a request that is not a navigation when its address carries a secret', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.page.evaluate(() =>
    fetch('/note?key=url-secret')
      .then(() => 'sent')
      .catch(() => 'blocked'),
  );

  expect(outcome).toBe('blocked');
});

test('it runs the pages in the time zone it is given', async () => {
  const ctx = await setupTest();
  const zone = await ctx.page.evaluate(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);

  expect(zone).toBe('Pacific/Auckland');
});

test('it runs the pages in the locale it is given', async () => {
  const ctx = await setupTest();
  const language = await ctx.page.evaluate(() => navigator.language);

  expect(language).toBe('en-NZ');
});

test('it hides from the pages the flag that marks the browser driven', async () => {
  const ctx = await setupTest();
  const isDriven = await ctx.page.evaluate('navigator.webdriver');

  expect(isDriven).toBeFalse();
});

test('it tells the pages to reduce motion', async () => {
  const ctx = await setupTest();

  const isReduced = await ctx.page.evaluate(
    "matchMedia('(prefers-reduced-motion: reduce)').matches",
  );

  expect(isReduced).toBeTrue();
});

test('it refuses a permission that a page asks for, with no prompt', async () => {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = await mkdtemp(join(tmpdir(), 'launch-browser-prompt-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const xvfb = await startXvfb();

  stack.defer(() => {
    xvfb.stop();
  });

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response('<html><body>ready</body></html>', {
        headers: { 'Content-Type': 'text/html' },
      }),
  });

  stack.defer(() => site.stop(true));

  const proxy = await startCheckingProxy({
    checkAddress: () => true,
    resolveHost: () => Promise.resolve(['127.0.0.1']),
    scanURL: () => Promise.resolve(),
    scanText: () => Promise.resolve(),
    canTunnel: true,
  });

  stack.defer(() => proxy.stop());

  const state = await launchBrowser({
    home: join(folder, 'browser'),
    proxyPort: proxy.port,
    gate: {
      scan: () => Promise.resolve(),
      scanText: () => Promise.resolve(),
      scanCookies: () => Promise.resolve(),
    },
    timeZone: 'Pacific/Auckland',
    isHeadless: false,
    display: xvfb.display,
  });

  stack.defer(() => state.context.close());

  const page = await state.context.newPage();

  await page.goto(`http://127.0.0.1:${String(site.port)}/`);

  // a prompt left open never answers, and the test runs out of time
  const answer = await page.evaluate('Notification.requestPermission()');

  expect(answer).toBe('denied');
});

test("it passes one last feature switch that holds Playwright's list and nixie's 3 features", async () => {
  const ctx = await setupTest();

  const args = await readProcessArgs([
    `--user-data-dir=${join(ctx.home, 'profile')}`,
    '--remote-debugging-pipe',
  ]);

  const lists = args
    .filter((arg) => arg.startsWith('--disable-features='))
    .map((arg) => arg.slice('--disable-features='.length).split(','));

  const [playwrightList = [], readList = []] = lists;

  expect({ switchCount: lists.length, read: readList.toSorted() }).toStrictEqual({
    switchCount: 2,
    read: [
      ...playwrightList,
      'WebRtcHideLocalIpsWithMdns',
      'PasswordManagerOnboarding',
      'AutofillServerCommunication',
    ].toSorted(),
  });
});

test('it opens a page on a profile that another host locked', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'launch-browser-lock-'));
  const xvfb = await startXvfb();

  onTestFinished(async () => {
    xvfb.stop();

    await rm(folder, { recursive: true, force: true });
  });

  const profile = join(folder, 'browser', 'profile');
  const links = ['SingletonLock', 'SingletonCookie', 'SingletonSocket'];
  const staleTarget = (name: string) => join(folder, 'otherhost', name);

  await mkdir(profile, { recursive: true });

  await Promise.all(links.map((name) => symlink(staleTarget(name), join(profile, name))));

  const state = await launchBrowser({
    home: join(folder, 'browser'),
    proxyPort: 1,
    gate: {
      scan: () => Promise.resolve(),
      scanText: () => Promise.resolve(),
      scanCookies: () => Promise.resolve(),
    },
    timeZone: 'Pacific/Auckland',
    isHeadless: false,
    display: xvfb.display,
  });

  onTestFinished(() => state.context.close());

  const page = await state.context.newPage();
  const sum = await page.evaluate(() => 1 + 1);

  const remaining = await Promise.all(
    links.map((name) =>
      readlink(join(profile, name))
        .then((target) => target === staleTarget(name))
        .catch(() => false),
    ),
  );

  expect({ sum, remaining }).toStrictEqual({ sum: 2, remaining: [false, false, false] });
});
