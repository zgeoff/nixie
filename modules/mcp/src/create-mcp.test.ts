import { expect, test } from 'bun:test';
import type { PolicyInput } from '@heynixie/kernel';
import { manualClock, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { createMCP } from './create-mcp.ts';

async function setupTest() {
  const secretsService = secrets.create({ alsoKnown: new Set() });
  const clock = manualClock(0);
  const requests: string[] = [];
  const judged: PolicyInput[] = [];

  const testHost = await startTestHost({
    features: [createMCP({ usableBy: ['owner'], clock }).feature],
    services: [secretsService],
    workers: 'running',
    policy: (_wired, input) => {
      judged.push(input);

      return Promise.resolve({ kind: 'allow', reason: { text: 'as the test says', credits: [] } });
    },
    network: withSecrets(
      {
        localOrigins: new Set<string>(),

        // The slow server sends no reply until the request is given up, the strict one refuses every
        // key, and the broken one answers with an error. Any other lists one tool.
        fetch: (_pass, url, init) => {
          const server = new URL(url).hostname.replace('.example', '');

          requests.push(server);

          if (server === 'slow') {
            return new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(new Error('given up'));
              });
            });
          }

          if (server === 'broken') {
            return Promise.resolve(new Response('no', { status: 503 }));
          }

          if (server === 'strict') {
            return Promise.resolve(new Response('no', { status: 401 }));
          }

          const tools = [{ name: 'dig', inputSchema: { type: 'object' } }];
          const reply = Response.json({ jsonrpc: '2.0', id: 1, result: { tools } });

          return Promise.resolve(reply);
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      secretsService.unsealing,
    ),
  });

  const you = testHost.capability();

  return {
    you,
    judged,

    // The server that each request went to, in order.
    requests,
    listTools: () => [...testHost.host.effects().keys()].filter((name) => name.endsWith('.dig')),
    readFailing: async () => {
      const status = await you.act('kernel.status', {});

      return status.kind === 'done' ? status.value.failing : status;
    },
    readStarted: () => testHost.readKindPayloads('kernel.action-started'),
    connect: async (server: string) => {
      await you.act('mcp.connect', {
        server,
        url: `https://${server}.example/mcp`,
        key: 'pear-pear-pear-pear',
      });

      await waitForQuiet();
    },

    // Moves the time of the host and of the feature, and lets what fell due end.
    advance: async (durationMs: number) => {
      clock.advance(durationMs);
      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
  };
}

test('it tells the rules which connected server a tool uses, and that nobody knows its price', async () => {
  const ctx = await setupTest();

  await ctx.connect('ready');
  await ctx.you.actByName('ready.dig', {});

  const judged = ctx.judged.find((input) => input.operation === 'ready.dig');

  expect({ uses: judged?.impact.uses, price: judged?.impact.price }).toStrictEqual({
    uses: [{ type: 'mcp.server', id: expect.any(String) }],
    price: null,
  });
});

test('it lists a server at once while another that was connected before it stays silent', async () => {
  const ctx = await setupTest();

  await ctx.connect('slow');
  await ctx.connect('ready');

  expect(ctx.listTools()).toStrictEqual(['ready.dig']);
});

test('it gives up on a server that takes over 10 seconds to list its tools, and asks it again a minute later', async () => {
  const ctx = await setupTest();

  await ctx.connect('slow');
  await ctx.advance(10_000);
  await ctx.advance(59_000);

  const before = [...ctx.requests];

  await ctx.advance(1000);

  expect([before, ctx.requests]).toStrictEqual([['slow'], ['slow', 'slow']]);
});

test('it waits longer each time a server refuses its key', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.advance(60_000);
  await ctx.advance(119_000);

  const before = ctx.requests.length;

  await ctx.advance(1000);

  expect([before, ctx.requests.length]).toStrictEqual([2, 3]);
});

test('it lists a server at once while another waits after a failure, and asks that one no sooner', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.connect('ready');

  expect([ctx.listTools(), ctx.requests]).toStrictEqual([['ready.dig'], ['strict', 'ready']]);
});

test('it lists a server that is connected again at once, though its last listing failed', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.you.act('mcp.disconnect', { server: 'strict' });
  await ctx.connect('strict');

  expect(ctx.requests).toStrictEqual(['strict', 'strict']);
});

test('it shows that a listing keeps failing, also after another server was listed', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.advance(60_000);
  await ctx.connect('ready');

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([
    {
      worker: 'mcp.list-tools',
      times: 2,
      sinceMs: 0,
      reason: 'the server refused the key',
    },
  ]);
});

test('it counts a listing that failed once as one failure, though another server was listed since', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.connect('ready');

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([]);
});

test('it shows no failure of a server that is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.advance(60_000);
  await ctx.you.act('mcp.disconnect', { server: 'strict' });

  await waitForQuiet();

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([]);
});

test('it shows why the server that is left keeps failing, once the other is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.connect('broken');
  await ctx.advance(60_000);
  await ctx.you.act('mcp.disconnect', { server: 'strict' });

  await waitForQuiet();

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([
    {
      worker: 'mcp.list-tools',
      times: expect.any(Number),
      sinceMs: 0,
      reason: 'the server answered with status 503',
    },
  ]);
});

test('it asks a server again at its own time while another stays silent', async () => {
  const ctx = await setupTest();

  await ctx.connect('strict');
  await ctx.advance(59_000);
  await ctx.connect('slow');
  await ctx.advance(1000);

  expect(ctx.requests).toStrictEqual(['strict', 'slow', 'strict']);
});

test.each([
  ['the path', 'https://orchard.example/pear-pear-pear/mcp'],
  ['the path, percent-encoded', 'https://orchard.example/%70ear%2Dpear-pear/mcp'],
  ['a part of the path that the address drops', 'https://orchard.example/pear-pear-pear/../mcp'],
  ['a path that a line break splits', 'https://orchard.example/pear-\npear-pear/mcp'],
  [
    'a part that a line break splits and the address drops',
    'https://orchard.example/pear-\npear-pear/../mcp',
  ],
  ['the host, in capitals', 'https://PEAR-PEAR-PEAR.example/mcp'],
  ['a host that nixie takes no address of', 'https://pear-pear-pear.example./mcp'],
  ['the query', 'https://orchard.example/mcp?key=pear-pear-pear'],
  ['the fragment, percent-encoded', 'https://orchard.example/mcp#%70ear-pear-pear'],
  ['the user part', 'https://pear-pear-pear@orchard.example/mcp'],
])('it refuses a key in %s, and keeps no record of the try', async (_part, url) => {
  const ctx = await setupTest();

  const refused = await ctx.you.act('mcp.connect', {
    server: 'orchard',
    url,
    key: 'pear-pear-pear',
  });

  const started = await ctx.readStarted();

  expect({ refused, started }).toStrictEqual({
    refused: {
      kind: 'invalid',
      issues: [
        {
          path: ['url'],
          message: 'leave the key out of the address, because nixie keeps the address in its log',
          isOwnMessage: true,
          code: 'custom',
        },
      ],
    },
    started: [],
  });
});

test('it refuses a key in the name of the server, and keeps no record of the try', async () => {
  const ctx = await setupTest();

  const refused = await ctx.you.act('mcp.connect', {
    server: 'pearpear1',
    url: 'https://orchard.example/mcp',
    key: 'pearpear1',
  });

  const started = await ctx.readStarted();

  expect({ refused, started }).toStrictEqual({
    refused: {
      kind: 'invalid',
      issues: [
        {
          path: ['server'],
          message: 'leave the key out of the name, because nixie keeps the name in its log',
          isOwnMessage: true,
          code: 'custom',
        },
      ],
    },
    started: [],
  });
});
