import { expect, test } from 'bun:test';
import type { PolicyInput } from '@heynixie/kernel';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { startOrchardHost } from './test-utils/start-orchard-host.ts';
import { withSignInSites } from './test-utils/with-sign-in-sites.ts';

async function setupTest() {
  const requests: string[] = [];
  const judged: PolicyInput[] = [];

  const ctx = await startOrchardHost({
    policy: (_wired, input) => {
      judged.push(input);

      return Promise.resolve({ kind: 'allow', reason: { text: 'as the test says', credits: [] } });
    },

    // The slow server sends no reply until the request is given up, the strict one refuses every token,
    // and the broken one answers with an error. Any other lists one tool.
    findSite: withSignInSites((hostname) => () => {
      const server = hostname.replace('.example', '');

      requests.push(server);

      if (server === 'slow') {
        return new Promise(() => {});
      }

      if (server === 'broken') {
        return Promise.resolve(new Response('no', { status: 503 }));
      }

      if (server === 'strict') {
        return Promise.resolve(new Response('no', { status: 403 }));
      }

      const tools = [{ name: 'dig', inputSchema: { type: 'object' } }];

      return Promise.resolve(Response.json({ jsonrpc: '2.0', id: 2, result: { tools } }));
    }),
  });

  const you = ctx.you();

  return {
    you,
    judged,

    // The server that each request went to, in order.
    requests,
    listTools: ctx.listTools,
    readFailing: async () => {
      const status = await you.act('kernel.status', {});

      return status.kind === 'done' ? status.value.failing : status;
    },
    readPlaceKinds: (tool: string) =>
      ctx.host.host.writePorts((wired) =>
        Promise.resolve(ctx.parts.mcp.readPlaceKinds(wired, tool)),
      ),
    connect: (server: string) => ctx.connectServer(server),
    advance: ctx.advance,
  };
}

test('it tells the rules which connected server a tool uses', async () => {
  const ctx = await setupTest();

  await ctx.connect('ready');
  await ctx.you.actByName('ready.dig', {});

  expect(ctx.judged.find((input) => input.operation === 'ready.dig')?.impact.uses).toStrictEqual([
    { type: 'mcp.server', id: expect.any(String) },
  ]);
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

test('it waits longer each time a server refuses its sign-in', async () => {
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
      reason: 'the server refused the sign-in',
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

test('it gives tasks the kinds of place of a tool that changes something, until its server is gone', async () => {
  const ctx = await setupTest();

  await ctx.connect('ready');

  const before = await ctx.readPlaceKinds('ready.dig');

  await ctx.you.act('mcp.disconnect', { server: 'ready' });

  const after = await ctx.readPlaceKinds('ready.dig');

  expect([before, after]).toStrictEqual([['server'], null]);
});
