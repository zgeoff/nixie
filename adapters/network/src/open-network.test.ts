import { expect, onTestFinished, test } from 'bun:test';
import { brotliCompressSync, deflateSync, gzipSync, zstdCompressSync } from 'node:zlib';
import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import type { NetworkRequest, NetworkSocketRequest } from '@heynixie/kernel';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { openNetwork } from './open-network.ts';
import { createTestCertificate } from './test-utils/create-test-certificate.ts';
import { openTestNetwork } from './test-utils/open-test-network.ts';

// A raw listener on both loopbacks counts every connection, so "nothing left" can't hide behind a
// failed TLS handshake. A loopback site serves the requests that should arrive.
function setupTest() {
  const answers = new Map<string, (readonly string[])[]>();

  const lookups: string[] = [];
  const counted = { connections: 0 };
  const reached: string[] = [];
  const closed: number[] = [];

  const listener = Bun.listen({
    hostname: '::',
    port: 0,
    socket: {
      open: (connection) => {
        counted.connections += 1;

        connection.end();
      },
      data: () => {},
    },
  });

  onTestFinished(() => {
    listener.stop(true);
  });

  const answerSite = (request: Request, server: Bun.Server<undefined>): Response | undefined => {
    const url = new URL(request.url);

    reached.push(`${request.headers.get('host') ?? ''}${url.pathname}`);

    if (url.pathname === '/away') {
      return new Response(null, {
        status: 302,
        headers: { location: `http://inside.test:${String(listener.port)}/` },
      });
    }

    if (url.pathname === '/gzip') {
      return new Response(gzipSync('the packed shed'), {
        headers: { 'content-encoding': 'gzip' },
      });
    }

    // the first bytes of a packed reply, which unpack to nothing yet
    if (url.pathname === '/held') {
      return new Response(
        new ReadableStream({
          start: (controller) => {
            controller.enqueue(gzipSync('the packed shed').subarray(0, 10));
          },
        }),
        { headers: { 'content-encoding': 'gzip' } },
      );
    }

    if (url.pathname === '/bomb') {
      return new Response(brotliCompressSync(Buffer.alloc(4096)), {
        headers: { 'content-encoding': 'br' },
      });
    }

    if (url.pathname === '/odd') {
      return new Response('???', { headers: { 'content-encoding': 'snappy' } });
    }

    if (url.pathname === '/slow') {
      return new Response(
        new ReadableStream({
          start: (controller) => {
            controller.enqueue(new TextEncoder().encode('half'));
          },
        }),
      );
    }

    if (url.pathname === '/talk' && server.upgrade(request)) {
      return undefined;
    }

    return new Response('the shed');
  };

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerSite,
    websocket: {
      close: () => {
        closed.push(1);
      },
      message: (socket, message) => {
        if (message === 'drop') {
          socket.close();
        } else if (message === 'many') {
          for (let sent = 0; sent < 10_001; sent += 1) {
            socket.send('.');
          }
        } else if (message === 'flood') {
          socket.sendBinary(new Uint8Array(17 * 1024 * 1024));
        } else if (typeof message === 'string') {
          socket.send(`heard ${message}`);
        } else {
          socket.sendBinary(message);
        }
      },
    },
  });

  onTestFinished(() => site.stop(true));

  const resolveHost = (host: string): Promise<readonly string[]> => {
    lookups.push(host);

    return Promise.resolve(answers.get(host)?.shift() ?? []);
  };

  return {
    // A site of its own that gives one reply.
    serve: (reply: Response): string => {
      const own = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => reply });

      onTestFinished(() => own.stop(true));

      return own.url.href;
    },

    // A site that writes these bytes to each connection and then ends it.
    serveRaw: (bytes: string): string => {
      const own = Bun.listen({
        hostname: '127.0.0.1',
        port: 0,
        socket: {
          data: (connection) => {
            connection.end(bytes);
          },
        },
      });

      onTestFinished(() => {
        own.stop(true);
      });

      return `http://127.0.0.1:${String(own.port)}/`;
    },
    lookups,
    counted,
    reached,
    closed,
    answer: (host: string, ...lists: (readonly string[])[]) => {
      answers.set(host, lists);
    },

    // One piece of work whose pass names the URL's own place, on a network that lists the place as
    // local when the test says so.
    reach: (url: string, place: { within?: string; isLocal?: boolean } = {}) => {
      const origin = new URL(url).origin.replace(/^ws/u, 'http');
      const over = new AbortController();

      const heard = { count: 0 };

      const opened = createNetworkPass(
        [{ origin, within: place.within ?? null }],
        over.signal,
        () => {
          heard.count += 1;
        },
      );

      const network = openNetwork({
        hostAddresses: ['192.168.7.7'],
        deniedRanges: ['198.41.0.0/24', '10.66.0.0/16'],
        localOrigins: place.isLocal === true ? [origin] : [],
        resolveHost,
      });

      return {
        over,
        heard,
        network,
        pass: opened.pass,
        hasLeft: opened.hasLeft,
        fetch: (init?: NetworkRequest) => network.fetch(opened.pass, url, init),
        connect: (init?: NetworkSocketRequest) => network.connect(opened.pass, url, init),
      };
    },
    listenerPort: listener.port,
    sitePort: site.port ?? 0,
  };
}

test('it refuses a place that is not on the pass before a name is looked up', async () => {
  const ctx = setupTest();

  ctx.answer('other.test', ['93.184.216.34']);

  const work = ctx.reach('https://shed.test/');
  const sent = work.network.fetch(work.pass, 'https://other.test/');

  await expect(sent).rejects.toBeInstanceOf(PlaceRefusedError);

  expect({ lookups: ctx.lookups, hasLeft: work.hasLeft() }).toStrictEqual({
    lookups: [],
    hasLeft: false,
  });
});

test.each([
  { scheme: 'http', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'https', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'http', addresses: ['::1'], refused: '::1' },
  { scheme: 'https', addresses: ['::ffff:127.0.0.1'], refused: '::ffff:127.0.0.1' },
  { scheme: 'http', addresses: ['192.168.1.4'], refused: '192.168.1.4' },
  { scheme: 'https', addresses: ['169.254.169.254'], refused: '169.254.169.254' },
  { scheme: 'http', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
  { scheme: 'https', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
])(
  '#fetch refuses a $scheme host that resolves to $addresses, after one lookup and with no connection',
  async (row) => {
    const ctx = setupTest();

    ctx.answer('shed.test', row.addresses);

    const work = ctx.reach(`${row.scheme}://shed.test:${String(ctx.listenerPort)}/tools`);

    await expect(work.fetch()).rejects.toMatchObject({
      name: 'PlaceRefusedError',
      message: expect.stringContaining(
        `shed.test resolves to ${row.refused}, which is not a public address`,
      ),
      canClear: false,
    });

    expect({
      lookups: ctx.lookups,
      connections: ctx.counted.connections,
      hasLeft: work.hasLeft(),
    }).toStrictEqual({ lookups: ['shed.test'], connections: 0, hasLeft: false });
  },
);

test.each([
  { scheme: 'ws', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'wss', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'wss', addresses: ['::1'], refused: '::1' },
  { scheme: 'ws', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
  { scheme: 'wss', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
])(
  '#connect refuses a $scheme host that resolves to $addresses, after one lookup and with no connection',
  async (row) => {
    const ctx = setupTest();

    ctx.answer('shed.test', row.addresses);

    const work = ctx.reach(`${row.scheme}://shed.test:${String(ctx.listenerPort)}/`);

    await expect(work.connect()).rejects.toMatchObject({
      name: 'PlaceRefusedError',
      message: expect.stringContaining(
        `shed.test resolves to ${row.refused}, which is not a public address`,
      ),
    });

    expect({
      lookups: ctx.lookups,
      connections: ctx.counted.connections,
      hasLeft: work.hasLeft(),
    }).toStrictEqual({ lookups: ['shed.test'], connections: 0, hasLeft: false });
  },
);

test.each(['http', 'https'])(
  '#fetch refuses a %s host when one of its addresses is outside the range that was allowed',
  async (scheme) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['192.168.1.4', '10.0.0.7']);

    const work = ctx.reach(`${scheme}://shed.test:${String(ctx.listenerPort)}/`, {
      within: '192.168.1.0/24',
    });

    await expect(work.fetch()).rejects.toThrow(
      'shed.test resolves to 10.0.0.7, which is outside the range 192.168.1.0/24',
    );

    expect(ctx.counted.connections).toBe(0);
  },
);

test.each([
  { name: 'loopback', within: '127.0.0.0/8', address: '127.0.0.1' },
  { name: 'loopback on IPv6', within: '::/0', address: '::1' },
  { name: 'loopback in an IPv6 address', within: '::/0', address: '::ffff:127.0.0.1' },
  { name: 'a link-local address', within: '169.254.0.0/16', address: '169.254.169.254' },
  { name: 'a link-local address on IPv6', within: 'fe80::/10', address: 'fe80::1' },
  { name: 'an address of this machine', within: '192.168.7.0/24', address: '192.168.7.7' },
  { name: 'a denied address', within: '10.0.0.0/8', address: '10.66.0.4' },
])('it never reaches $name through a range', async (row) => {
  const ctx = setupTest();

  ctx.answer('shed.test', [row.address]);

  const work = ctx.reach(`http://shed.test:${String(ctx.listenerPort)}/`, { within: row.within });

  await expect(work.fetch()).rejects.toMatchObject({ canClear: false });

  expect(ctx.counted.connections).toBe(0);
});

test.each([
  { form: 'a decimal IPv4 literal', host: '2130706433', named: '127.0.0.1' },
  { form: 'an IPv6 loopback literal', host: '[::1]', named: '::1' },
  { form: 'an IPv4-mapped private literal', host: '[::ffff:10.0.0.1]', named: '::ffff:a00:1' },
])('it checks an address literal in the URL: $form', async (row) => {
  const ctx = setupTest();
  const work = ctx.reach(`http://${row.host}:${String(ctx.listenerPort)}/`);

  await expect(work.fetch()).rejects.toThrow(
    `${row.named} resolves to ${row.named}, which is not a public address`,
  );

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: [],
    connections: 0,
  });
});

test('#connect checks an address literal in the URL', async () => {
  const ctx = setupTest();
  const work = ctx.reach(`wss://[::1]:${String(ctx.listenerPort)}/`);

  await expect(work.connect()).rejects.toBeInstanceOf(PlaceRefusedError);

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: [],
    connections: 0,
  });
});

test.each(['https://shed.test/', 'http://shed.test/'])(
  "it refuses a caller's Host header for %s",
  async (url) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['93.184.216.34']);

    const work = ctx.reach(url);

    await expect(work.fetch({ headers: { Host: 'other.test' } })).rejects.toThrow(
      'only the network sets the Host header',
    );

    expect({ lookups: ctx.lookups, hasLeft: work.hasLeft() }).toStrictEqual({
      lookups: [],
      hasLeft: false,
    });
  },
);

test("#connect refuses a caller's Host header", async () => {
  const ctx = setupTest();
  const work = ctx.reach('wss://shed.test/');
  const opening = work.connect({ headers: new Headers({ host: 'other.test' }) });

  await expect(opening).rejects.toThrow('only the network sets the Host header');

  expect(ctx.lookups).toBeEmpty();
});

test('it refuses a host that resolves to no address, in a way that can clear', async () => {
  const ctx = setupTest();
  const work = ctx.reach('https://maps.test/search');

  await expect(work.fetch()).rejects.toMatchObject({
    message: expect.stringContaining('maps.test resolves to no address'),
    canClear: true,
  });

  expect(work.hasLeft()).toBeFalse();
});

test('it refuses a host whose lookup fails, in a way that can clear', async () => {
  const network = openNetwork({
    hostAddresses: [],
    deniedRanges: [],
    localOrigins: [],
    resolveHost: () => Promise.reject(new Error('getaddrinfo ENOTFOUND maps.test')),
  });

  const opened = createNetworkPass(
    [{ origin: 'https://maps.test', within: null }],
    new AbortController().signal,
  );

  const sent = network.fetch(opened.pass, 'https://maps.test/search');

  await expect(sent).rejects.toMatchObject({
    message: 'nixie did not contact https://maps.test: maps.test did not resolve',
    canClear: true,
  });

  expect(opened.hasLeft()).toBeFalse();
});

test.each([
  { name: 'the caller', abort: 'caller' },
  { name: 'the end of the work', abort: 'work' },
] as const)('it stops at once during the lookup when $name cuts it off', async (row) => {
  const network = openNetwork({
    hostAddresses: [],
    deniedRanges: [],
    localOrigins: [],
    resolveHost: () => new Promise<readonly string[]>(() => {}),
  });

  const ends = { caller: new AbortController(), work: new AbortController() };

  const opened = createNetworkPass(
    [{ origin: 'https://maps.test', within: null }],
    ends.work.signal,
  );

  const sent = network.fetch(opened.pass, 'https://maps.test/', { signal: ends.caller.signal });
  const opening = network.connect(opened.pass, 'wss://maps.test/', { signal: ends.caller.signal });

  ends[row.abort].abort(new Error('the account was disconnected'));

  const settled = await Promise.allSettled([sent, opening]);

  expect(settled).toStrictEqual([
    { status: 'rejected', reason: new Error('the account was disconnected') },
    { status: 'rejected', reason: new Error('the account was disconnected') },
  ]);

  expect(opened.hasLeft()).toBeFalse();
});

test.each([
  { name: 'a denied range', hostAddresses: [], deniedRanges: ['10.0.0.0/33'] },
  { name: 'a denied range of words', hostAddresses: [], deniedRanges: ['not-a-range'] },
  { name: "an address of the machine's own", hostAddresses: ['nowhere'], deniedRanges: [] },
])('it refuses to open with a bad setting: $name', (row) => {
  expect(() =>
    openNetwork({
      hostAddresses: row.hostAddresses,
      deniedRanges: row.deniedRanges,
      localOrigins: [],
      resolveHost: () => Promise.resolve([]),
    }),
  ).toThrow('is not an address or a network');
});

test('it connects to the address it checked when a second lookup would answer another', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1'], ['10.0.0.7']);

  const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/tools`, { isLocal: true });

  const reply = await work.fetch();

  expect({
    text: await reply.text(),
    lookups: ctx.lookups,
    reached: ctx.reached,
    hasLeft: work.hasLeft(),
  }).toStrictEqual({
    text: 'the shed',
    lookups: ['shed.test'],
    reached: [`shed.test:${String(ctx.sitePort)}/tools`],
    hasLeft: true,
  });
});

test('it reaches a host that has only an IPv6 address', async () => {
  const ctx = setupTest();

  const site = Bun.serve({
    hostname: '::1',
    port: 0,
    routes: { '/*': new Response('the shed over IPv6') },
  });

  onTestFinished(() => site.stop(true));

  ctx.answer('shed.test', ['::1']);

  const reply = await ctx
    .reach(`http://shed.test:${String(site.port)}/`, { isLocal: true })
    .fetch();

  const text = await reply.text();

  expect(text).toBe('the shed over IPv6');
});

test('it returns a redirect unfollowed, even when the request asks to follow it', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);
  ctx.answer('inside.test', ['127.0.0.1']);

  const reply = await ctx
    .reach(`http://shed.test:${String(ctx.sitePort)}/away`, { isLocal: true })
    .fetch({ redirect: 'follow' });

  expect({
    status: reply.status,
    location: reply.headers.get('location'),
    lookups: ctx.lookups,
    connections: ctx.counted.connections,
  }).toStrictEqual({
    status: 302,
    location: `http://inside.test:${String(ctx.listenerPort)}/`,
    lookups: ['shed.test'],
    connections: 0,
  });
});

test('#connect opens nothing when the upgrade is answered with a redirect', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);
  ctx.answer('inside.test', ['127.0.0.1']);

  const work = ctx.reach(`ws://shed.test:${String(ctx.sitePort)}/away`, { isLocal: true });

  await expect(work.connect()).rejects.toThrow('the socket to shed.test');

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: ['shed.test'],
    connections: 0,
  });
});

test('it opens a reply that the service packed', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const reply = await ctx
    .reach(`http://shed.test:${String(ctx.sitePort)}/gzip`, { isLocal: true })
    .fetch();

  expect({
    text: await reply.text(),
    encoding: reply.headers.get('content-encoding'),
  }).toStrictEqual({ text: 'the packed shed', encoding: null });
});

test('it notes a request as it leaves, its reply, and the bytes that a decoder still holds back', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/held`, { isLocal: true });

  const reply = await work.fetch();

  const reading = reply.text();

  await waitFor(() => {
    expect(work.heard.count).toBe(3);
  });

  work.over.abort(new Error('the work ended'));

  await expect(reading).rejects.toThrow('the work ended');
});

test('it stops noting the bytes of a packed reply once as many came as the reply may unpack to', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/gzip`, { isLocal: true });

  const reply = await work.fetch({ maxBytes: 15 });
  const text = await reply.text();

  // the connection and the reply count, and the 30 packed bytes or more don't
  expect({ text, heard: work.heard.count }).toStrictEqual({ text: 'the packed shed', heard: 2 });
});

test('it notes nothing for a connection that never opens', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  // no one listens on port 1
  const work = ctx.reach('http://shed.test:1/', { isLocal: true });

  await expect(work.fetch()).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  expect(work.heard.count).toBe(0);
});

test('it notes nothing for a request that is refused', async () => {
  const ctx = setupTest();
  const work = ctx.reach('https://shed.test/');

  await expect(work.fetch()).rejects.toMatchObject({ name: 'PlaceRefusedError' });

  expect(work.heard.count).toBe(0);
});

test.each([NaN, Infinity, 1.5])(
  'it sends nothing for a reply limit of %p, which is no whole number of bytes',
  async (maxBytes) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['127.0.0.1']);

    const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/`, { isLocal: true });

    await expect(work.fetch({ maxBytes })).rejects.toThrow(RangeError);

    expect({ reached: ctx.reached, hasLeft: work.hasLeft() }).toStrictEqual({
      reached: [],
      hasLeft: false,
    });
  },
);

test.each([
  { encoding: 'gzip', body: gzipSync('the packed shed') },
  { encoding: 'deflate', body: deflateSync('the packed shed') },
  { encoding: 'br', body: brotliCompressSync('the packed shed') },
  { encoding: 'zstd', body: zstdCompressSync('the packed shed') },
])('it fails a reply packed as $encoding that is cut short', async (row) => {
  const ctx = setupTest();

  const cut = new Uint8Array(row.body.subarray(0, -5));

  const url = ctx.serve(new Response(cut, { headers: { 'content-encoding': row.encoding } }));

  const reply = await ctx.reach(url, { isLocal: true }).fetch();

  await expect(reply.text()).rejects.toThrow();
});

test.each([
  { encoding: 'gzip', body: gzipSync('the packed shed') },
  { encoding: 'deflate', body: deflateSync('the packed shed') },
  { encoding: 'br', body: brotliCompressSync('the packed shed') },
])('it fails a reply packed as $encoding with more bytes after its end', async (row) => {
  const ctx = setupTest();

  const longer = new Uint8Array(Buffer.concat([row.body, row.body.subarray(0, -1)]));

  const url = ctx.serve(new Response(longer, { headers: { 'content-encoding': row.encoding } }));

  const reply = await ctx.reach(url, { isLocal: true }).fetch();

  await expect(reply.text()).rejects.toThrow();
});

test.each([
  { framing: 'content-length: 0', end: '' },
  { framing: 'transfer-encoding: chunked', end: '0\r\n\r\n' },
])('it reads an empty reply with $framing that names an encoding as empty', async (row) => {
  const ctx = setupTest();

  const url = ctx.serveRaw(
    `HTTP/1.1 401 Unauthorized\r\ncontent-encoding: gzip\r\n${row.framing}\r\n\r\n${row.end}`,
  );

  const reply = await ctx.reach(url, { isLocal: true }).fetch();
  const text = await reply.text();

  expect({ status: reply.status, text }).toStrictEqual({ status: 401, text: '' });
});

test('it hands on what a packed reply holds so far, and cuts it off once the work ends', async () => {
  const ctx = setupTest();

  // the whole text, without the 8 bytes that end a gzip body
  const packed = new Uint8Array(gzipSync('half').subarray(0, -8));

  const body = new ReadableStream({
    start: (controller) => {
      controller.enqueue(packed);
    },
  });

  const url = ctx.serve(new Response(body, { headers: { 'content-encoding': 'gzip' } }));
  const work = ctx.reach(url, { isLocal: true });

  const reply = await work.fetch();

  const reader = reply.body?.getReader();

  const first = await reader?.read();

  work.over.abort(new Error('the work ended'));

  await expect(reader?.read()).rejects.toThrow('the work ended');

  expect(first).toStrictEqual({ done: false, value: Buffer.from('half') });
});

test('it fails a plain reply whose connection ends before the reply does', async () => {
  const ctx = setupTest();

  const url = ctx.serveRaw(
    'HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n8\r\nhalf the\r\n',
  );

  const reply = await ctx.reach(url, { isLocal: true }).fetch();

  await expect(reply.text()).rejects.toThrow();
});

test('it refuses a reply that is packed in a way it can not open', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/odd`, { isLocal: true });

  await expect(work.fetch()).rejects.toThrow('the reply is packed as snappy');

  expect(work.hasLeft()).toBeTrue();
});

test('it gives up on a reply past its limit, counted once it is unpacked', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const reply = await ctx
    .reach(`http://shed.test:${String(ctx.sitePort)}/bomb`, { isLocal: true })
    .fetch({ maxBytes: 4095 });

  await expect(reply.text()).rejects.toThrow('the reply is larger than 4095 bytes');
});

test('it reads a reply that is as large as its limit', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const reply = await ctx
    .reach(`http://shed.test:${String(ctx.sitePort)}/bomb`, { isLocal: true })
    .fetch({ maxBytes: 4096 });

  const bytes = await reply.arrayBuffer();

  expect(bytes.byteLength).toBe(4096);
});

test.each(['caller', 'work'] as const)(
  'it stops waiting for a body that never ends once the %s ends, and says that nothing left',
  async (by) => {
    const ctx = setupTest();
    const work = ctx.reach('https://shed.test/letters');
    const ends = { caller: new AbortController(), work: work.over };

    const sent = work.fetch({
      method: 'POST',
      body: new ReadableStream({ start: () => {} }),
      signal: ends.caller.signal,
    });

    ends[by].abort(new Error('the work has ended'));

    await expect(sent).rejects.toThrow('the work has ended');

    expect({ lookups: ctx.lookups, hasLeft: work.hasLeft() }).toStrictEqual({
      lookups: [],
      hasLeft: false,
    });
  },
);

test('it cuts off a reply halfway once the work ends', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const work = ctx.reach(`http://shed.test:${String(ctx.sitePort)}/slow`, { isLocal: true });

  const reply = await work.fetch();

  const reading = reply.text();

  work.over.abort(new Error('the work has ended'));

  await expect(reading).rejects.toThrow('the work has ended');
});

test('it opens a socket to the address it checked, under the name of the host', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1'], ['10.0.0.7']);

  const socket = await ctx
    .reach(`ws://shed.test:${String(ctx.sitePort)}/talk`, { isLocal: true })
    .connect();

  socket.send('one');
  socket.send(new Uint8Array([7, 8]));
  socket.send('drop');

  const heard = await Array.fromAsync(socket.messages);

  expect({ heard, lookups: ctx.lookups, reached: ctx.reached }).toStrictEqual({
    heard: ['heard one', new Uint8Array([7, 8])],
    lookups: ['shed.test'],
    reached: [`shed.test:${String(ctx.sitePort)}/talk`],
  });
});

test('it ends a socket once too many messages wait to be read', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const work = ctx.reach(`ws://shed.test:${String(ctx.sitePort)}/talk`, { isLocal: true });

  const socket = await work.connect();

  socket.send('many');

  // The site closes the socket only because this side did.
  await waitFor(() => {
    expect(ctx.closed).toBeArrayOfSize(1);
  });

  await expect(Array.fromAsync(socket.messages)).rejects.toThrow('sent more than nixie could read');
});

test('it ends a socket that sends a message past the limit', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const socket = await ctx
    .reach(`ws://shed.test:${String(ctx.sitePort)}/talk`, { isLocal: true })
    .connect();

  socket.send('flood');

  await expect(Array.fromAsync(socket.messages)).rejects.toThrow('sent more than nixie could read');
});

test.each(['caller', 'work'] as const)(
  'it closes a socket that the %s cuts off, and ends its messages with the reason',
  async (by) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['127.0.0.1']);

    const caller = new AbortController();

    const work = ctx.reach(`ws://shed.test:${String(ctx.sitePort)}/talk`, { isLocal: true });

    const socket = await work.connect({ signal: caller.signal });

    const reading = Array.fromAsync(socket.messages);
    const ends = { caller, work: work.over };

    ends[by].abort(new Error('the sign-in ended'));

    await expect(reading).rejects.toThrow('the sign-in ended');

    expect(() => {
      socket.send('one more');
    }).toThrow('the sign-in ended');
  },
);

test('it refuses a TLS site whose certificate no trusted authority signed', async () => {
  const ctx = setupTest();

  const certificate = await createTestCertificate(['shed.test']);

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: certificate,
    routes: { '/*': new Response('the shed') },
  });

  onTestFinished(() => site.stop(true));

  ctx.answer('shed.test', ['127.0.0.1'], ['127.0.0.1']);

  const port = String(site.port);
  const sent = ctx.reach(`https://shed.test:${port}/`, { isLocal: true }).fetch();

  await expect(sent).rejects.toThrow('the connection to shed.test failed: self signed certificate');

  const opening = ctx.reach(`wss://shed.test:${port}/talk`, { isLocal: true }).connect();

  await expect(opening).rejects.toThrow(
    'the connection to shed.test failed: TLS handshake failed: self signed certificate',
  );
});

test.each(['http', 'https'])(
  '#fetch refuses a %s host whose address takes no connection, in a way that can clear',
  async (scheme) => {
    const ctx = setupTest();
    const closed = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
    const closedPort = String(closed.port);

    closed.stop(true);
    ctx.answer('shed.test', ['127.0.0.1']);

    const work = ctx.reach(`${scheme}://shed.test:${closedPort}/`, { isLocal: true });

    await expect(work.fetch()).rejects.toMatchObject({
      message: expect.stringContaining(`connect ECONNREFUSED 127.0.0.1:${closedPort}`),
      canClear: true,
    });

    expect(work.hasLeft()).toBeFalse();
  },
);

test.each(['ws', 'wss'])(
  '#connect refuses a %s host whose address takes no connection, in a way that can clear',
  async (scheme) => {
    const ctx = setupTest();
    const closed = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
    const closedPort = String(closed.port);

    closed.stop(true);
    ctx.answer('shed.test', ['127.0.0.1']);

    const work = ctx.reach(`${scheme}://shed.test:${closedPort}/talk`, { isLocal: true });

    await expect(work.connect()).rejects.toMatchObject({
      message: expect.stringContaining('the connection to shed.test failed: Failed to connect'),
      canClear: true,
    });

    expect(work.hasLeft()).toBeFalse();
  },
);

test('it fails, with no refusal, when an http site drops the request it received', async () => {
  const ctx = setupTest();

  const site = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (connection) => {
        connection.terminate();
      },
    },
  });

  onTestFinished(() => {
    site.stop(true);
  });

  ctx.answer('shed.test', ['127.0.0.1'], ['127.0.0.1']);

  const work = ctx.reach(`http://shed.test:${String(site.port)}/`, { isLocal: true });
  const sent = work.fetch();

  await expect(sent).rejects.toBeInstanceOf(Error);
  await expect(sent).rejects.not.toBeInstanceOf(SendRefusedError);

  const call = ctx.reach(`ws://shed.test:${String(site.port)}/talk`, { isLocal: true });
  const opening = call.connect();

  await expect(opening).rejects.toThrow(`the socket to shed.test:${String(site.port)} failed`);
  await expect(opening).rejects.not.toBeInstanceOf(SendRefusedError);

  expect([work.hasLeft(), call.hasLeft()]).toStrictEqual([true, true]);
});

test('it fails, with no refusal, when an https site drops the request it received', async () => {
  const certificate = await createTestCertificate(['shed.test']);

  const site = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    tls: certificate,
    socket: {
      data: (connection) => {
        connection.terminate();
      },
    },
  });

  onTestFinished(() => {
    site.stop(true);
  });

  const origin = `https://shed.test:${String(site.port)}`;

  const network = openTestNetwork(
    {
      hostAddresses: [],
      deniedRanges: [],
      localOrigins: [origin],
      resolveHost: () => Promise.resolve(['127.0.0.1']),
    },
    certificate.cert,
  );

  const opened = createNetworkPass([{ origin, within: null }], new AbortController().signal);
  const sent = network.fetch(opened.pass, `${origin}/`);

  await expect(sent).rejects.toBeInstanceOf(Error);
  await expect(sent).rejects.not.toBeInstanceOf(SendRefusedError);

  expect(opened.hasLeft()).toBeTrue();
});
