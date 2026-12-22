import { expect, onTestFinished, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import { AddressRefusedError } from './address-refused-error.ts';
import { openNetwork } from './open-network.ts';
import { createTestCertificate } from './test-utils/create-test-certificate.ts';
import { openTestNetwork } from './test-utils/open-test-network.ts';
import { settle } from './test-utils/settle.ts';

// A raw listener on both loopbacks counts every connection, so "nothing left" can't hide behind a
// failed TLS handshake. A loopback site serves the requests that should arrive.
function setupTest() {
  const answers = new Map<string, (readonly string[])[]>();

  const lookups: string[] = [];
  const counted = { connections: 0 };
  const reached: string[] = [];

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
      message: (socket, message) => {
        if (message === 'drop') {
          socket.close();
        } else {
          socket.send(`heard ${String(message)}`);
        }
      },
    },
  });

  onTestFinished(() => site.stop(true));

  const network = openNetwork({
    deniedRanges: ['198.41.0.0/24'],
    resolveHost: (host) => {
      lookups.push(host);

      return Promise.resolve(answers.get(host)?.shift() ?? []);
    },
  });

  return {
    network,
    lookups,
    counted,
    reached,
    answer: (host: string, ...lists: (readonly string[])[]) => {
      answers.set(host, lists);
    },
    listenerPort: listener.port,
    sitePort: site.port ?? 0,
  };
}

test.each([
  { scheme: 'http', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'https', addresses: ['127.0.0.1'], refused: '127.0.0.1' },
  { scheme: 'http', addresses: ['::1'], refused: '::1' },
  { scheme: 'https', addresses: ['::ffff:127.0.0.1'], refused: '::ffff:127.0.0.1' },
  { scheme: 'http', addresses: ['192.168.1.4'], refused: '192.168.1.4' },
  { scheme: 'https', addresses: ['169.254.169.254'], refused: '169.254.169.254' },
  { scheme: 'http', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
  { scheme: 'https', addresses: ['93.184.216.34', '10.0.0.7'], refused: '10.0.0.7' },
  { scheme: 'http', addresses: ['198.41.0.9'], refused: '198.41.0.9' },
])(
  '#fetch refuses a $scheme host that resolves to $addresses, after one lookup and with no connection',
  async (row) => {
    const ctx = setupTest();

    ctx.answer('shed.test', row.addresses);

    const sent = ctx.network.fetch(`${row.scheme}://shed.test:${String(ctx.listenerPort)}/tools`);

    await expect(sent).rejects.toThrowWithMessage(
      AddressRefusedError,
      `shed.test resolves to ${row.refused}, which is not a public address`,
    );

    await settle(sent);

    expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
      lookups: ['shed.test'],
      connections: 0,
    });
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

    const opening = ctx.network.connect(`${row.scheme}://shed.test:${String(ctx.listenerPort)}/`, {
      headers: new Headers(),
      signal: new AbortController().signal,
    });

    await expect(opening).rejects.toThrowWithMessage(
      AddressRefusedError,
      `shed.test resolves to ${row.refused}, which is not a public address`,
    );

    await settle(opening);

    expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
      lookups: ['shed.test'],
      connections: 0,
    });
  },
);

test.each(['http', 'https'])(
  '#fetch refuses a %s host the user named when one of its addresses is outside the range',
  async (scheme) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['127.0.0.1', '10.0.0.7']);

    const sent = ctx.network
      .allowing(() => Promise.resolve('127.0.0.0/8'))
      .fetch(`${scheme}://shed.test:${String(ctx.listenerPort)}/`);

    await expect(sent).rejects.toThrow(AddressRefusedError);

    await settle(sent);

    expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
      lookups: ['shed.test'],
      connections: 0,
    });
  },
);

test.each(['ws', 'wss'])(
  '#connect refuses a %s host the user named when one of its addresses is outside the range',
  async (scheme) => {
    const ctx = setupTest();

    ctx.answer('shed.test', ['127.0.0.1', '10.0.0.7']);

    const opening = ctx.network
      .allowing(() => Promise.resolve('127.0.0.0/8'))
      .connect(`${scheme}://shed.test:${String(ctx.listenerPort)}/`, {
        headers: new Headers(),
        signal: new AbortController().signal,
      });

    await expect(opening).rejects.toThrow(AddressRefusedError);

    await settle(opening);

    expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
      lookups: ['shed.test'],
      connections: 0,
    });
  },
);

test.each([
  { form: 'a decimal IPv4 literal', host: '2130706433', named: '127.0.0.1' },
  { form: 'an IPv6 loopback literal', host: '[::1]', named: '::1' },
  { form: 'an IPv4-mapped private literal', host: '[::ffff:10.0.0.1]', named: '::ffff:a00:1' },
])('it checks an address literal in the URL: $form', async (row) => {
  const ctx = setupTest();
  const sent = ctx.network.fetch(`http://${row.host}:${String(ctx.listenerPort)}/`);

  await expect(sent).rejects.toThrowWithMessage(
    AddressRefusedError,
    `${row.named} resolves to ${row.named}, which is not a public address`,
  );

  await settle(sent);

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: [],
    connections: 0,
  });
});

test('#connect checks an address literal in the URL', async () => {
  const ctx = setupTest();

  const opening = ctx.network.connect(`wss://[::1]:${String(ctx.listenerPort)}/`, {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  await expect(opening).rejects.toThrow(AddressRefusedError);

  await settle(opening);

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: [],
    connections: 0,
  });
});

test('it refuses a host with a non-public address and names the address', async () => {
  const ctx = setupTest();

  ctx.answer('maps.test', ['10.0.0.7']);

  const rejected = ctx.network.fetch('https://maps.test/search');

  await expect(rejected).rejects.toThrowWithMessage(
    AddressRefusedError,
    'maps.test resolves to 10.0.0.7, which is not a public address',
  );

  await settle(rejected);
});

test('it refuses a URL that does not parse, and names it', async () => {
  const ctx = setupTest();
  const rejected = ctx.network.fetch('http://maps test/');

  await expect(rejected).rejects.toThrowWithMessage(
    AddressRefusedError,
    'http://maps test/ is not a URL',
  );

  await settle(rejected);
});

test('#connect refuses a URL that does not parse, and names it', async () => {
  const ctx = setupTest();

  const opening = ctx.network.connect('ws://maps test/', {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  await expect(opening).rejects.toThrowWithMessage(
    AddressRefusedError,
    'ws://maps test/ is not a URL',
  );

  await settle(opening);
});

test('it refuses a host that resolves to no address', async () => {
  const ctx = setupTest();
  const rejected = ctx.network.fetch('https://maps.test/search');

  await expect(rejected).rejects.toThrowWithMessage(
    AddressRefusedError,
    'maps.test resolves to no address',
  );

  await settle(rejected);
});

test('it refuses a host whose lookup fails, and names the host', async () => {
  const network = openNetwork({
    deniedRanges: [],
    resolveHost: () => Promise.reject(new Error('getaddrinfo ENOTFOUND maps.test')),
  });

  const rejected = network.fetch('https://maps.test/search');

  await expect(rejected).rejects.toThrowWithMessage(
    AddressRefusedError,
    'maps.test did not resolve',
  );

  await settle(rejected);
});

test('it rejects at once with the reason when it is aborted during the lookup', async () => {
  const network = openNetwork({
    deniedRanges: [],
    resolveHost: () => new Promise<readonly string[]>(() => {}),
  });

  const controller = new AbortController();

  const sent = network.fetch('https://maps.test/search', { signal: controller.signal });

  controller.abort(new Error('the account was disconnected'));

  await expect(sent).rejects.toThrow('the account was disconnected');

  await settle(sent);
});

test('#connect rejects at once with the reason when it is aborted during the lookup', async () => {
  const network = openNetwork({
    deniedRanges: [],
    resolveHost: () => new Promise<readonly string[]>(() => {}),
  });

  const controller = new AbortController();

  const opening = network.connect('wss://maps.test/talk', {
    headers: new Headers(),
    signal: controller.signal,
  });

  controller.abort(new Error('the sign-in ended'));

  await expect(opening).rejects.toThrow('the sign-in ended');

  await settle(opening);
});

test('it refuses an address in a range the deployment denies', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['198.41.0.200']);

  const rejected = ctx.network.fetch('https://shed.test/');

  await expect(rejected).rejects.toThrowWithMessage(
    AddressRefusedError,
    'shed.test resolves to 198.41.0.200, which is not a public address',
  );

  await settle(rejected);
});

test.each(['10.0.0.0/33', 'not-a-range'])(
  'it refuses to open with the denied range %s',
  (range) => {
    expect(() =>
      openNetwork({ deniedRanges: [range], resolveHost: () => Promise.resolve([]) }),
    ).toThrowWithMessage(Error, `${range} is not an address or a network`);
  },
);

test('it connects to the address it checked when a second lookup would answer another', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1'], ['10.0.0.7']);

  const reply = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .fetch(`http://shed.test:${String(ctx.sitePort)}/tools`);

  expect({ text: await reply.text(), lookups: ctx.lookups, reached: ctx.reached }).toStrictEqual({
    text: 'the shed',
    lookups: ['shed.test'],
    reached: [`shed.test:${String(ctx.sitePort)}/tools`],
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

  const reply = await ctx.network
    .allowing(() => Promise.resolve('::1/128'))
    .fetch(`http://shed.test:${String(site.port)}/`);

  const text = await reply.text();

  expect(text).toBe('the shed over IPv6');
});

test('it reaches the paired host on an address inside its range', async () => {
  const ctx = setupTest();

  ctx.answer('tracker.test', ['127.0.0.1']);

  const reply = await ctx.network
    .allowing((host) =>
      Promise.resolve(new Map([['tracker.test', '127.0.0.0/8']]).get(host) ?? null),
    )
    .fetch(`http://tracker.test:${String(ctx.sitePort)}/mcp`);

  expect({ status: reply.status, reached: ctx.reached }).toStrictEqual({
    status: 200,
    reached: [`tracker.test:${String(ctx.sitePort)}/mcp`],
  });
});

test('it refuses another host that resolves to a private address', async () => {
  const ctx = setupTest();

  ctx.answer('other.test', ['127.0.0.1']);

  const sent = ctx.network
    .allowing((host) =>
      Promise.resolve(new Map([['tracker.test', '127.0.0.0/8']]).get(host) ?? null),
    )
    .fetch(`http://other.test:${String(ctx.listenerPort)}/mcp`);

  await expect(sent).rejects.toThrow('not a public address');

  await settle(sent);

  expect(ctx.counted.connections).toBe(0);
});

test('it refuses the paired host when it resolves outside the range', async () => {
  const ctx = setupTest();

  ctx.answer('tracker.test', ['127.0.0.1']);

  const sent = ctx.network
    .allowing((host) =>
      Promise.resolve(new Map([['tracker.test', '10.20.0.0/16']]).get(host) ?? null),
    )
    .fetch(`http://tracker.test:${String(ctx.listenerPort)}/mcp`);

  await expect(sent).rejects.toThrowWithMessage(
    AddressRefusedError,
    'tracker.test resolves to 127.0.0.1, which is outside the range 10.20.0.0/16',
  );

  await settle(sent);

  expect(ctx.counted.connections).toBe(0);
});

test('it returns a redirect unfollowed, even when the request asks to follow it', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);
  ctx.answer('inside.test', ['127.0.0.1']);

  const reply = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.0/8'))
    .fetch(`http://shed.test:${String(ctx.sitePort)}/away`, { redirect: 'follow' });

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

test('it checks the address of a redirect the caller follows, so a redirect into a private host is refused', async () => {
  const ctx = setupTest();

  ctx.answer('inside.test', ['10.0.0.7']);

  const sent = ctx.network.fetch(`http://inside.test:${String(ctx.listenerPort)}/`);

  await expect(sent).rejects.toThrowWithMessage(
    AddressRefusedError,
    'inside.test resolves to 10.0.0.7, which is not a public address',
  );

  await settle(sent);

  expect(ctx.counted.connections).toBe(0);
});

test('#connect opens nothing when the upgrade is answered with a redirect', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);
  ctx.answer('inside.test', ['127.0.0.1']);

  const opening = ctx.network
    .allowing(() => Promise.resolve('127.0.0.0/8'))
    .connect(`ws://shed.test:${String(ctx.sitePort)}/away`, {
      headers: new Headers(),
      signal: new AbortController().signal,
    });

  await expect(opening).rejects.toThrow('the socket to shed.test');

  await settle(opening);

  expect({ lookups: ctx.lookups, connections: ctx.counted.connections }).toStrictEqual({
    lookups: ['shed.test'],
    connections: 0,
  });
});

test('it opens a socket to the address it checked, under the name of the host', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1'], ['10.0.0.7']);

  const socket = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(`ws://shed.test:${String(ctx.sitePort)}/talk`, {
      headers: new Headers(),
      signal: new AbortController().signal,
    });

  socket.send('one');
  socket.send('two');
  socket.send('drop');

  const heard = await Array.fromAsync(socket.messages);

  expect({ heard, lookups: ctx.lookups, reached: ctx.reached }).toStrictEqual({
    heard: ['heard one', 'heard two'],
    lookups: ['shed.test'],
    reached: [`shed.test:${String(ctx.sitePort)}/talk`],
  });
});

test('it closes a socket that is aborted, and ends its messages with the reason', async () => {
  const ctx = setupTest();

  ctx.answer('shed.test', ['127.0.0.1']);

  const controller = new AbortController();

  const socket = await ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(`ws://shed.test:${String(ctx.sitePort)}/talk`, {
      headers: new Headers(),
      signal: controller.signal,
    });

  const reading = Array.fromAsync(socket.messages);

  controller.abort(new Error('the sign-in ended'));

  await expect(reading).rejects.toThrow('the sign-in ended');

  await settle(reading);
});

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

  ctx.answer('shed.test', ['127.0.0.1']);

  const sent = ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .fetch(`https://shed.test:${String(site.port)}/`);

  await expect(sent).rejects.toThrowWithMessage(
    SendRefusedError,
    'the connection to shed.test failed: self signed certificate',
  );

  await settle(sent);
});

test('#connect refuses a TLS site whose certificate no trusted authority signed', async () => {
  const ctx = setupTest();

  const certificate = await createTestCertificate(['shed.test']);

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: certificate,
    routes: { '/*': new Response('the shed') },
  });

  onTestFinished(() => site.stop(true));

  ctx.answer('shed.test', ['127.0.0.1']);

  const opening = ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(`wss://shed.test:${String(site.port)}/talk`, {
      headers: new Headers(),
      signal: new AbortController().signal,
    });

  await expect(opening).rejects.toThrowWithMessage(
    SendRefusedError,
    'the connection to shed.test failed: TLS handshake failed: self signed certificate',
  );

  await settle(opening);
});

test.each(['http', 'https'])(
  '#fetch refuses a %s host whose checked address refuses the connection',
  async (scheme) => {
    const ctx = setupTest();
    const closed = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
    const closedPort = closed.port;

    closed.stop(true);
    ctx.answer('shed.test', ['127.0.0.1']);

    const sent = ctx.network
      .allowing(() => Promise.resolve('127.0.0.1/32'))
      .fetch(`${scheme}://shed.test:${String(closedPort)}/`);

    await expect(sent).rejects.toThrowWithMessage(
      SendRefusedError,
      `the connection to shed.test failed: connect ECONNREFUSED 127.0.0.1:${String(closedPort)}`,
    );

    await settle(sent);
  },
);

test.each(['ws', 'wss'])(
  '#connect refuses a %s host whose checked address refuses the connection',
  async (scheme) => {
    const ctx = setupTest();
    const closed = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
    const closedPort = closed.port;

    closed.stop(true);
    ctx.answer('shed.test', ['127.0.0.1']);

    const opening = ctx.network
      .allowing(() => Promise.resolve('127.0.0.1/32'))
      .connect(`${scheme}://shed.test:${String(closedPort)}/talk`, {
        headers: new Headers(),
        signal: new AbortController().signal,
      });

    await expect(opening).rejects.toThrowWithMessage(
      SendRefusedError,
      'the connection to shed.test failed: Failed to connect',
    );

    await settle(opening);
  },
);

test('#fetch fails, with no refusal, when an http site drops the request it received', async () => {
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

  ctx.answer('shed.test', ['127.0.0.1']);

  const sent = ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .fetch(`http://shed.test:${String(site.port)}/`);

  await expect(sent).rejects.toBeInstanceOf(Error);
  await expect(sent).rejects.not.toBeInstanceOf(SendRefusedError);

  await settle(sent);
});

test('#fetch fails, with no refusal, when an https site drops the request it received', async () => {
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

  const network = openTestNetwork(
    { deniedRanges: [], resolveHost: () => Promise.resolve(['127.0.0.1']) },
    certificate.cert,
  );

  const sent = network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .fetch(`https://shed.test:${String(site.port)}/`);

  await expect(sent).rejects.toBeInstanceOf(Error);
  await expect(sent).rejects.not.toBeInstanceOf(SendRefusedError);

  await settle(sent);
});

test('#connect fails, with no refusal, when a site drops the upgrade it received', async () => {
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

  ctx.answer('shed.test', ['127.0.0.1']);

  const opening = ctx.network
    .allowing(() => Promise.resolve('127.0.0.1/32'))
    .connect(`ws://shed.test:${String(site.port)}/talk`, {
      headers: new Headers(),
      signal: new AbortController().signal,
    });

  await expect(opening).rejects.toThrow(`the socket to shed.test:${String(site.port)} failed`);
  await expect(opening).rejects.not.toBeInstanceOf(SendRefusedError);

  await settle(opening);
});

test('it makes an address refusal a send refusal, so a send that meets it ends refused', () => {
  expect(new AddressRefusedError('shed.test resolves to 10.0.0.7')).toBeInstanceOf(
    SendRefusedError,
  );
});
