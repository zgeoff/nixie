import { expect, onTestFinished, test } from 'bun:test';
import { openGuestProxies } from '@heynixie/network';
import { askProxy } from '@heynixie/network/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { makeGuestScan } from './make-guest-scan.ts';
import { startTypingHost } from './test-utils/start-typing-host.ts';

function setupTest() {
  const lookedUp: string[] = [];

  const end = new AbortController();

  onTestFinished(() => {
    end.abort();
  });

  const proxies = openGuestProxies({
    resolveHost: (host) => {
      lookedUp.push(host);

      return Promise.resolve(['127.0.0.1']);
    },
    hostAddresses: [],
    deniedRanges: [],
  });

  return {
    lookedUp,

    // The port of a proxy that scans for the kept value with the real scanner.
    startProxy: async (kept: string) => {
      const secretsService = secrets.create({
        browsers: buildTestBrowsers(),
        alsoKnown: new Set([kept]),
      });

      const proxy = await proxies.start({
        scan: makeGuestScan(secretsService.scanText, () => 'no value was typed'),
        carriesPages: true,
        signal: end.signal,
      });

      onTestFinished(proxy.close);

      return proxy.port;
    },
  };
}

test.each([
  { part: 'address', request: { url: 'http://pages.test/?q=marrowfat-kept-7' }, isPage: true },
  { part: 'headers', request: { headers: 'X-Note: marrowfat-kept-7' }, isPage: true },
  { part: 'body', request: { body: 'marrowfat-kept-7' }, isPage: false },
])('it refuses a request with a kept value in its $part', (row) => {
  const secretsService = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(['marrowfat-kept-7']),
  });

  const found = makeGuestScan(
    secretsService.scanText,
    () => 'no value was typed',
  )({
    url: 'http://pages.test/',
    headers: '',
    body: '',
    isPage: row.isPage,
    ...row.request,
  });

  expect(found).toStrictEqual({ rule: 'kept' });
});

test.each([
  { written: 'as it is kept', kept: 'marrowfat-kept-7', host: 'marrowfat-kept-7.pages.test' },
  { written: 'in capitals', kept: 'marrowfat-kept-7', host: 'MARROWFAT-KEPT-7.pages.test' },
  {
    written: 'with a wide letter',
    kept: 'marrowfat-kept-7',
    host: '%EF%BD%8Darrowfat-kept-7.pages.test',
  },
  {
    written: 'without its capitals',
    kept: 'Marrowfat-Kept-7',
    host: 'marrowfat-kept-7.pages.test',
  },
  {
    written: 'in letters outside ASCII',
    kept: 'crème-brûlée-7',
    host: 'xn--crme-brle-7-z9at4w.pages.test',
  },
  {
    written: 'in Greek capitals',
    kept: 'ΜΙΚΡΌΣ-ΚΉΠΟΣ',
    host: '%CE%9C%CE%99%CE%9A%CE%A1%CE%8C%CE%A3-%CE%9A%CE%89%CE%A0%CE%9F%CE%A3.pages.test',
  },
  {
    written: 'in Greek, encoded without its capitals',
    kept: 'ΜΙΚΡΌΣ-ΚΉΠΟΣ',
    host: new URL('http://ΜΙΚΡΌΣ-ΚΉΠΟΣ.pages.test/').hostname,
  },
  { written: 'as a number', kept: '1572395042', host: '1572395042' },
])('it looks up no tunnel host that holds a kept value written $written', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(row.kept);
  const reply = await askProxy(port, `CONNECT ${row.host}:443 HTTP/1.1\r\n\r\n`);

  expect({ reply, lookedUp: ctx.lookedUp }).toStrictEqual({
    reply: expect.toEndWith('the request holds a secret'),
    lookedUp: [],
  });
});

test('it looks up no host of a plain request that holds a kept value without its capitals', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy('Marrowfat-Kept-7');
  const reply = await askProxy(port, 'GET http://marrowfat-kept-7.pages.test/ HTTP/1.1\r\n\r\n');

  expect({ reply, lookedUp: ctx.lookedUp }).toStrictEqual({
    reply: expect.toEndWith('the request holds a secret'),
    lookedUp: [],
  });
});

test('it tells the driver that a host holds a kept value without its capitals', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy('Marrowfat-Kept-7');

  const reply = await fetch(`http://127.0.0.1:${String(port)}/scan`, {
    method: 'POST',
    body: JSON.stringify({ url: 'https://marrowfat-kept-7.pages.test/', headers: '', body: '' }),
  });

  const answer = await reply.json();

  expect(answer).toStrictEqual({ rule: 'kept' });
});

test.each([
  { part: 'header', head: 'X-Note: crème-brûlée-7\r\n', body: '' },
  { part: 'body', head: 'Content-Length: 14\r\n', body: 'crème-brûlée-7' },
])('it refuses a request with a kept value written as latin1 in its $part', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy('crème-brûlée-7');

  const request = `POST http://pages.test/ HTTP/1.1\r\n${row.head}\r\n${row.body}`;

  const reply = await askProxy(port, Buffer.from(request, 'latin1'));

  expect({ reply, lookedUp: ctx.lookedUp }).toStrictEqual({
    reply: expect.toEndWith('the request holds a secret'),
    lookedUp: [],
  });
});

test('it passes a page whose path holds the letters of a kept value in another case', () => {
  const secretsService = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(['Marrowfat-Kept-7']),
  });

  const request = {
    url: 'https://pages.test/marrowfat-kept-7',
    headers: '',
    body: '',
    isPage: true,
  };

  expect(makeGuestScan(secretsService.scanText, () => 'no value was typed')(request)).toBeNull();
});

test('it passes a command request with a token that nixie does not keep', () => {
  const service = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(['marrowfat-kept-7']),
  });

  const scan = makeGuestScan(service.scanText, () => 'no value was typed');
  const fixture = ['z8X3m2Q', '7v5N4w9'].join('');

  const found = scan({
    url: `http://pages.test/?token=${fixture}`,
    headers: '',
    body: '',
    isPage: false,
  });

  expect(found).toBeNull();
});

test.each([
  { what: 'the value to its own site', url: 'https://shop.test/', more: '', rule: null },
  { what: 'the value to another site', url: 'https://pages.test/', more: '', rule: 'kept' },
  {
    what: 'another kept value beside it',
    url: 'https://shop.test/',
    more: '&note=marrowfat-kept-7',
    rule: 'kept',
  },
  {
    what: 'another kept value in percent escapes beside it',
    url: 'https://shop.test/',
    more: '&note=%6Darrowfat-kept-7',
    rule: 'kept',
  },
])('it answers $rule when the page of a typed value sends $what', async (row) => {
  const host = await startTypingHost(['marrowfat-kept-7']);

  const scan = makeGuestScan(
    host.service.scanText,
    host.service.unsealing.pageChecks.findRequestRefusal,
  );

  const found = await host.readWhileTyped('parsnip-typed-9', () =>
    scan({
      url: row.url,
      headers: 'Origin: https://shop.test',
      body: `password=parsnip-typed-9${row.more}`,
      isPage: true,
    }),
  );

  expect(found?.rule ?? null).toBe(row.rule);
});
