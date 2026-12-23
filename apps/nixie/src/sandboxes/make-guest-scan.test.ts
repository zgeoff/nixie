import { expect, onTestFinished, test } from 'bun:test';
import { openGuestProxies } from '@heynixie/network';
import { askProxy } from '@heynixie/network/test-utils';
import { secrets } from '@heynixie/secrets';
import { makeGuestScan } from './make-guest-scan.ts';

test.each([
  { part: 'address', request: { url: 'http://pages.test/?q=marrowfat-kept-7' }, isPage: true },
  { part: 'headers', request: { headers: 'X-Note: marrowfat-kept-7' }, isPage: true },
  { part: 'body', request: { body: 'marrowfat-kept-7' }, isPage: false },
])('it refuses a request with a kept value in its $part', (row) => {
  const vault = secrets.create({
    alsoKnown: new Set(['marrowfat-kept-7']),
  });

  const found = makeGuestScan(vault.scanText)({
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
  { written: 'as a number', kept: '1572395042', host: '1572395042' },
])('it looks up no tunnel host that holds a kept value written $written', async (row) => {
  const vault = secrets.create({
    alsoKnown: new Set([row.kept]),
  });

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

  const proxy = await proxies.start({
    scan: makeGuestScan(vault.scanText),
    canTunnel: true,
    signal: end.signal,
  });

  onTestFinished(proxy.close);

  const reply = await askProxy(proxy.port, `CONNECT ${row.host}:443 HTTP/1.1\r\n\r\n`);

  expect({ reply, lookedUp }).toStrictEqual({
    reply: expect.toEndWith('the request holds a secret'),
    lookedUp: [],
  });
});

test.each([
  { url: 'http://marrowfat-kept-7.pages.test/' },
  { url: 'https://MARROWFAT-KEPT-7.pages.test/' },
])('it refuses the address $url, whose host leaves without the capitals of a kept value', (row) => {
  const vault = secrets.create({
    alsoKnown: new Set(['Marrowfat-Kept-7']),
  });

  const request = { url: row.url, headers: '', body: '', isPage: true };

  expect(makeGuestScan(vault.scanText)(request)).toStrictEqual({ rule: 'kept' });
});

test('it passes a page whose path holds the letters of a kept value in another case', () => {
  const vault = secrets.create({
    alsoKnown: new Set(['Marrowfat-Kept-7']),
  });

  const request = {
    url: 'https://pages.test/marrowfat-kept-7',
    headers: '',
    body: '',
    isPage: true,
  };

  expect(makeGuestScan(vault.scanText)(request)).toBeNull();
});

test('it looks for the public shapes of keys in all but the traffic of a page', () => {
  const asked: boolean[] = [];

  const scan = makeGuestScan((_text, options) => {
    asked.push(options.shapes);

    return null;
  });

  const request = { url: 'http://pages.test/', headers: '', body: '' };
  const found = [scan({ ...request, isPage: true }), scan({ ...request, isPage: false })];

  expect({ found, asked }).toStrictEqual({
    found: [null, null],
    asked: [false, false, false, true, true, true],
  });
});
