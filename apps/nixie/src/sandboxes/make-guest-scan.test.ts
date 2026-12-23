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
  { written: 'as it is kept', host: 'marrowfat-kept-7.pages.test' },
  { written: 'in capitals', host: 'MARROWFAT-KEPT-7.pages.test' },
  { written: 'with a wide letter', host: '%EF%BD%8Darrowfat-kept-7.pages.test' },
])('it looks up no tunnel host that holds a kept value written $written', async (row) => {
  const vault = secrets.create({
    alsoKnown: new Set(['marrowfat-kept-7']),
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
