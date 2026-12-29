import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { askProxy } from '../test-utils/ask-proxy.ts';
import { openTestGuestProxies } from '../test-utils/open-test-guest-proxies.ts';
import { openGuestProxies } from './open-guest-proxies.ts';
import type { GuestProxies, ScannedRequest } from './types.ts';

function setupTest() {
  const arrived: string[] = [];

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;

      arrived.push(path);

      if (path === '/slow') {
        return new Promise<Response>(() => {});
      }

      return Response.json({
        path,
        host: request.headers.get('host'),
        connection: request.headers.get('connection'),
        proxy: request.headers.get('proxy-connection'),
        body: await request.text(),
      });
    },
  });

  onTestFinished(() => site.stop(true));

  const end = new AbortController();

  onTestFinished(() => {
    end.abort();
  });

  const scanned: ScannedRequest[] = [];

  // Refuses a request that holds the word marrowfat, in any part of it.
  const scan = (request: ScannedRequest) => {
    scanned.push(request);

    return [request.url, request.headers, request.body].some((text) => text.includes('marrowfat'))
      ? { rule: 'kept-value' }
      : null;
  };

  const startOn = async (proxies: GuestProxies, carriesPages: boolean) => {
    const proxy = await proxies.start({ scan, carriesPages, signal: end.signal });

    onTestFinished(proxy.close);

    return proxy.port;
  };

  return {
    arrived,
    scanned,
    scan,
    end,
    site: `pages.test:${String(site.port)}`,
    startProxy: (carriesPages: boolean) => startOn(openTestGuestProxies(), carriesPages),
    startFailing: async () => {
      const proxy = await openTestGuestProxies().start({
        scan: () => {
          throw new Error('the scanner is not running');
        },
        carriesPages: true,
        signal: end.signal,
      });

      return proxy.port;
    },
    startReal: (addresses: readonly string[], deniedRanges: readonly string[]) =>
      startOn(
        openGuestProxies({
          resolveHost: () => Promise.resolve(addresses),
          hostAddresses: [],
          deniedRanges,
        }),
        true,
      ),
  };
}

test('it forwards a plain request, scans all of it first, and names the host itself', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const reply = await askProxy(
    port,
    `POST http://${ctx.site}/up?q=1 HTTP/1.1\r\nHost: other.test\r\nProxy-Connection: keep-alive\r\nX-Note: chitted\r\nContent-Length: 5\r\n\r\npeas!`,
  );

  expect({ reply, scanned: ctx.scanned }).toStrictEqual({
    reply: expect.stringContaining(
      JSON.stringify({
        path: '/up',
        host: ctx.site,
        connection: 'close',
        proxy: null,
        body: 'peas!',
      }),
    ),
    scanned: [
      {
        url: `http://${ctx.site}/up?q=1`,
        headers: `POST /up?q=1 HTTP/1.1\r\nHost: ${ctx.site}\r\nX-Note: chitted\r\nContent-Length: 5\r\nConnection: close\r\n\r\n`,
        body: 'peas!',
        isPage: false,
      },
    ],
  });
});

test('it scans a body that is no UTF-8 as latin1 too, apart from the first reading', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const head = `POST http://${ctx.site}/up HTTP/1.1\r\nContent-Length: 9\r\n\r\n`;

  await askProxy(port, Buffer.from(`${head}plumÿpear`, 'latin1'));

  expect(ctx.scanned.map((request) => request.body)).toStrictEqual(['plum\u{FFFD}pear\0plumÿpear']);
});

test.each([
  { account: 'command', isPage: false },
  { account: 'browser', isPage: true },
])('it scans the destination of a $account tunnel', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(row.isPage);

  const reply = await askProxy(
    port,
    `CONNECT ${ctx.site} HTTP/1.1\r\n\r\nGET /x HTTP/1.1\r\nHost: pages.test\r\nConnection: close\r\n\r\n`,
  );

  expect({ reply, scanned: ctx.scanned }).toStrictEqual({
    reply: expect.stringMatching(/^HTTP\/1\.1 200 Connection Established\r\n\r\n.*"path":"\/x"/su),
    scanned: [
      { url: `https://${ctx.site}/`, headers: `Host: ${ctx.site}`, body: '', isPage: row.isPage },
    ],
  });
});

test.each([
  { part: 'URL', head: '', path: '/?q=marrowfat', body: '' },
  { part: 'header', head: 'X-Note: marrowfat\r\n', path: '/', body: '' },
  { part: 'body', head: 'Content-Length: 9\r\n', path: '/', body: 'marrowfat' },
])('it refuses a request whose $part holds a secret, and sends nothing upstream', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const reply = await askProxy(
    port,
    `POST http://${ctx.site}${row.path} HTTP/1.1\r\nHost: pages.test\r\n${row.head}\r\n${row.body}`,
  );

  expect({ reply, arrived: ctx.arrived }).toStrictEqual({
    reply: expect.stringMatching(/^HTTP\/1\.1 403 Forbidden.*the request holds a secret$/su),
    arrived: [],
  });
});

test('it scans the very bytes and the length that it sends, however the guest wrote them', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const reply = await askProxy(
    port,
    `POST http://${ctx.site}/x/%2E%2E/up HTTP/1.1\r\nX-Note: crème\r\nContent-Length: 0006\r\n\r\ncrème`,
  );

  expect({ reply, scanned: ctx.scanned }).toStrictEqual({
    reply: expect.stringMatching(/"path":"\/up".*"body":"crème"/su),
    scanned: [
      {
        url: `http://${ctx.site}/x/%2E%2E/up`,
        headers: `POST /up HTTP/1.1\r\nHost: ${ctx.site}\r\nX-Note: crème\r\nContent-Length: 6\r\nConnection: close\r\n\r\n`,
        body: 'crème',
        isPage: false,
      },
    ],
  });
});

test('it scans the port that a tunnel goes to, also when it is the default one', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(true);

  await askProxy(port, 'CONNECT Pages.test:0443 HTTP/1.1\r\n\r\n');

  expect(ctx.scanned).toStrictEqual([
    { url: 'https://Pages.test:0443/', headers: 'Host: pages.test:443', body: '', isPage: true },
  ]);
});

test.each([
  { form: 'as it is', host: 'marrowfat.pages.test' },
  { form: 'in capitals', host: 'MARROWFAT.pages.test' },
  { form: 'percent-encoded', host: '%6Darrowfat.pages.test' },
  { form: 'in full-width letters', host: '%EF%BD%8Darrowfat.pages.test' },
])('it refuses a tunnel whose host holds a secret $form', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(true);
  const reply = await askProxy(port, `CONNECT ${row.host}:443 HTTP/1.1\r\n\r\n`);

  expect(reply).toMatch(/^HTTP\/1\.1 403 Forbidden.*the request holds a secret$/su);
});

test('it scans the host of a tunnel as it is looked up, and as the guest wrote it', async () => {
  const ctx = setupTest();
  const lookedUp: string[] = [];

  const proxy = await openGuestProxies({
    resolveHost: (host) => {
      lookedUp.push(host);

      return Promise.resolve(['127.0.0.1']);
    },
    hostAddresses: [],
    deniedRanges: [],
  }).start({ scan: ctx.scan, carriesPages: true, signal: ctx.end.signal });

  onTestFinished(proxy.close);

  await askProxy(proxy.port, 'CONNECT %EF%BD%82EANS.test:443 HTTP/1.1\r\n\r\n');

  expect({ scanned: ctx.scanned, lookedUp }).toStrictEqual({
    scanned: [
      {
        url: 'https://%EF%BD%82EANS.test/',
        headers: 'Host: beans.test:443',
        body: '',
        isPage: true,
      },
    ],
    lookedUp: ['beans.test'],
  });
});

test.each([
  { part: 'method', line: 'marrowfat http://pages.test/ HTTP/1.1' },
  {
    part: 'host, once it is written as a site gets it',
    line: 'GET http://MARROWFAT.test/ HTTP/1.1',
  },
])('it refuses a request that holds a secret in its $part', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);
  const reply = await askProxy(port, `${row.line}\r\n\r\n`);

  expect(reply).toMatch(/^HTTP\/1\.1 403 Forbidden.*the request holds a secret$/su);
});

test('it hangs up on the guest when the site resets before it answers', async () => {
  const ctx = setupTest();

  const site = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket) => {
        socket.terminate();
      },
    },
  });

  onTestFinished(() => {
    site.stop(true);
  });

  const port = await ctx.startProxy(false);

  const reply = await askProxy(
    port,
    `GET http://pages.test:${String(site.port)}/ HTTP/1.1\r\n\r\n`,
  );

  expect(reply).toBe('');
});

test('it holds no more than 32 MiB of bodies for one guest', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const head = `POST http://${ctx.site}/up HTTP/1.1\r\nContent-Length: 1048576\r\n\r\n`;
  const replies = Array.from({ length: 33 }, () => askProxy(port, head));

  const refused = await Promise.race(replies);

  ctx.end.abort();

  const texts = await Promise.all(replies);

  expect({ refused, cut: texts.filter((text) => text === '').length }).toStrictEqual({
    refused: expect.stringMatching(/^HTTP\/1\.1 503 .*the proxy holds too much already$/su),
    cut: 32,
  });
});

test('it refuses a request that the scan fails on, and sends nothing upstream', async () => {
  const ctx = setupTest();

  const port = await ctx.startFailing();
  const plain = await askProxy(port, `GET http://${ctx.site}/ HTTP/1.1\r\n\r\n`);
  const tunnel = await askProxy(port, `CONNECT ${ctx.site} HTTP/1.1\r\n\r\n`);

  expect({ plain, tunnel, arrived: ctx.arrived }).toStrictEqual({
    plain: expect.stringMatching(/^HTTP\/1\.1 403 Forbidden.*could not be scanned/su),
    tunnel: expect.stringMatching(/^HTTP\/1\.1 403 Forbidden.*could not be scanned/su),
    arrived: [],
  });
});

test.each([
  {
    name: 'a chunked body, which it cannot scan before it sends',
    lines: ['Transfer-Encoding: chunked'],
    status: '411 Length Required',
  },
  {
    name: 'a body larger than it can scan',
    lines: ['Content-Length: 1048577'],
    status: '413 Payload Too Large',
  },
  {
    name: 'a body of two lengths',
    lines: ['Content-Length: 0', 'Content-Length: 9'],
    status: '400 Bad Request',
  },
  {
    name: 'a header that goes on over two lines',
    lines: ['X-Note: peas', ' and beans'],
    status: '400 Bad Request',
  },
])('it refuses $name', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const reply = await askProxy(
    port,
    `POST http://${ctx.site}/up HTTP/1.1\r\nHost: pages.test\r\n${row.lines.join('\r\n')}\r\n\r\n`,
  );

  expect({ reply, arrived: ctx.arrived }).toStrictEqual({
    reply: expect.stringContaining(`HTTP/1.1 ${row.status}\r\n`),
    arrived: [],
  });
});

test('it never forwards a second request on one connection', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  await askProxy(
    port,
    `GET http://${ctx.site}/first HTTP/1.1\r\n\r\nGET http://${ctx.site}/second HTTP/1.1\r\n\r\n`,
  );

  expect(ctx.arrived).toStrictEqual(['/first']);
});

test('it refuses a command tunnel whose destination holds a stored value', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);
  const reply = await askProxy(port, 'CONNECT marrowfat.pages.test:443 HTTP/1.1\r\n\r\n');

  expect({ reply, scanned: ctx.scanned }).toStrictEqual({
    reply: expect.stringMatching(/^HTTP\/1\.1 403 Forbidden.*the request holds a secret$/su),
    scanned: [
      {
        url: 'https://marrowfat.pages.test/',
        headers: 'Host: marrowfat.pages.test:443',
        body: '',
        isPage: false,
      },
    ],
  });
});

test.each([
  { addresses: ['127.0.0.1'], denied: [], why: 'which is not a public address' },
  { addresses: ['::1'], denied: [], why: 'which is not a public address' },
  { addresses: ['93.184.216.34', '10.0.0.7'], denied: [], why: 'which is not a public address' },
  { addresses: ['198.41.0.9'], denied: ['198.41.0.0/24'], why: 'which is in a denied range' },
])('it refuses a host at $addresses with $denied denied, $why', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startReal(row.addresses, row.denied);
  const plain = await askProxy(port, `GET http://${ctx.site}/ HTTP/1.1\r\n\r\n`);
  const tunnel = await askProxy(port, `CONNECT ${ctx.site} HTTP/1.1\r\n\r\n`);

  expect({ plain, tunnel, arrived: ctx.arrived }).toStrictEqual({
    plain: expect.toEndWith(row.why),
    tunnel: expect.toEndWith(row.why),
    arrived: [],
  });
});

test.each([
  ['http://127.0.0.1:PORT/'],
  ['http://2130706433:PORT/'],
  ['http://[::ffff:127.0.0.1]:PORT/'],
  ['http://user@127.0.0.1:PORT/'],
])('it refuses the private address %p with no lookup', async (template) => {
  const ctx = setupTest();

  const port = await ctx.startReal(['93.184.216.34'], []);

  const url = template.replace('PORT', ctx.site.split(':')[1] ?? '');

  const reply = await askProxy(port, `GET ${url} HTTP/1.1\r\n\r\n`);

  expect({ reply, arrived: ctx.arrived }).toStrictEqual({
    reply: expect.stringContaining('403 Forbidden'),
    arrived: [],
  });
});

test.each([
  { body: { url: 'https://pages.test/', headers: '', body: 'peas' }, rule: null },
  { body: { url: 'https://pages.test/', headers: '', body: 'marrowfat' }, rule: 'kept-value' },
])('it answers a driver that asks for a scan with the rule $rule', async (row) => {
  const ctx = setupTest();

  const port = await ctx.startProxy(true);

  const reply = await fetch(`http://127.0.0.1:${String(port)}/scan`, {
    method: 'POST',
    body: JSON.stringify(row.body),
  });

  expect({ status: reply.status, answer: await reply.json(), scanned: ctx.scanned }).toStrictEqual({
    status: 200,
    answer: { rule: row.rule },
    scanned: [{ ...row.body, isPage: true }],
  });
});

test('it answers a driver whose scan fails, or that asks for none, with an error', async () => {
  const ctx = setupTest();

  const failing = await ctx.startFailing();
  const working = await ctx.startProxy(true);

  const failed = await fetch(`http://127.0.0.1:${String(failing)}/scan`, {
    method: 'POST',
    body: JSON.stringify({ url: 'https://pages.test/', headers: '', body: '' }),
  });

  const malformed = await fetch(`http://127.0.0.1:${String(working)}/scan`, {
    method: 'POST',
    body: '{"url":"https://pages.test/"}',
  });

  expect([failed.status, malformed.status]).toStrictEqual([500, 400]);
});

test('it refuses scan requests on the command proxy', async () => {
  const ctx = setupTest();

  const port = await ctx.startProxy(false);

  const reply = await fetch(`http://127.0.0.1:${String(port)}/scan`, {
    method: 'POST',
    body: JSON.stringify({ url: 'https://pages.test/', headers: '', body: '' }),
  });

  expect({ status: reply.status, scanned: ctx.scanned }).toStrictEqual({
    status: 400,
    scanned: [],
  });
});

test('it cuts every connection once it ends, and keeps its port until it is closed', async () => {
  const ctx = setupTest();

  const proxy = await openTestGuestProxies().start({
    scan: () => null,
    carriesPages: false,
    signal: ctx.end.signal,
  });

  const port = proxy.port;
  const cut = askProxy(port, `GET http://${ctx.site}/slow HTTP/1.1\r\n\r\n`);

  await waitFor(() => {
    expect(ctx.arrived).toStrictEqual(['/slow']);
  });

  ctx.end.abort();

  const replies = [await cut, await askProxy(port, 'GET / HTTP/1.1\r\n\r\n')];

  proxy.close();

  await expect(askProxy(port, 'GET / HTTP/1.1\r\n\r\n')).rejects.toThrow();

  expect(replies).toStrictEqual(['', '']);
});
