import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildTool } from '../test-utils/build-tool.ts';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import type { StandInOptions } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';

async function setupTest(options: Partial<StandInOptions> = {}) {
  const server = createStandIn({
    key: 'pear-pear-pear-pear',
    tools: [buildTool(), buildTool({ name: 'water' })],
    ...options,
  });

  // The works that the rules ask about.
  const asking = new Set<string>();

  const ctx = await startOrchardHost({
    findSite: () => server.answerRequest,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: asking.has(input.operation) ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      }),
  });

  return {
    ...ctx,
    server,
    asking,
    connect: async () => {
      await ctx.you().act('mcp.connect', {
        server: 'orchard',
        url: 'https://orchard.example/mcp',
        key: 'pear-pear-pear-pear',
      });

      await waitForQuiet();
    },
    countListings: () =>
      server.requests.filter((request) => request.method === 'tools/list').length,
  };
}

test('it lists a server again as work starts, once its last listing is a minute old', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.advance(59_000);
  await ctx.openThread('job-1');

  await waitForQuiet();

  const early = ctx.countListings();

  await ctx.advance(1000);
  await ctx.openThread('job-2');

  await waitForQuiet();

  expect({ early, late: ctx.countListings() }).toStrictEqual({ early: 1, late: 2 });
});

test('it lists a server again an hour after the last listing when nothing works', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.advance(3_599_000);

  const early = ctx.countListings();

  await ctx.advance(1000);

  expect({ early, late: ctx.countListings() }).toStrictEqual({ early: 1, late: 2 });
});

test('it tells nobody of the first listing', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const news = await ctx.readNews('home');

  expect(news).toStrictEqual([]);
});

test('it keeps no record of a listing that changed nothing, and tells nobody', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.advance(3_600_000);

  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect({ listed: listed.length, news: await ctx.readNews('home') }).toStrictEqual({
    listed: 1,
    news: [],
  });
});

test('it keeps no record of a listing that gives the same tools in another order', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool({ name: 'water' }), buildTool()]);

  await ctx.advance(3_600_000);

  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect({ listed: listed.length, asked: ctx.countListings() }).toStrictEqual({
    listed: 1,
    asked: 2,
  });
});

test('it tells the user every change of the tools, and each thread that may use one which changed', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' }), buildTool({ name: 'graft' })]);

  await ctx.advance(3_600_000);

  const toldThread = {
    type: 'mcp.tools-changed',
    value: { server: 'orchard', changed: { named: ['prune'], more: 0 } },
  };

  expect({
    tools: ctx.listTools(),
    home: await ctx.readNews('home'),
    task: await ctx.readNews('task'),
  }).toStrictEqual({
    tools: ['orchard.prune', 'orchard.graft'],
    home: expect.toIncludeSameMembers([
      {
        type: 'mcp.tools-listed',
        value: {
          server: 'orchard',
          added: { named: ['graft'], more: 0 },
          changed: { named: ['prune'], more: 0 },
          gone: { named: ['water'], more: 0 },
        },
      },
      toldThread,
    ]),
    task: [toldThread],
  });
});

test('it keeps 10 lists of a server in a day, then asks it no more until the first is a day old', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  for (let hour = 1; hour <= 23; hour += 1) {
    ctx.server.setTools([buildTool({ description: `Prunes tree ${String(hour)}.` })]);

    await ctx.advance(3_600_000);
  }

  const [stopped] = await ctx.readServers();

  const asked = ctx.countListings();

  const kept = await ctx.host.readKindPayloads('mcp.listed');

  await ctx.advance(3_600_000);

  expect({
    asked,
    kept: kept.length,
    stopped,
    tools: ctx.listTools(),
    askedAfterADay: ctx.countListings(),
  }).toStrictEqual({
    asked: 10,
    kept: 10,
    stopped: expect.objectContaining({ asksAgainAtMs: 86_400_000, trouble: null }),
    tools: ['orchard.prune'],
    askedAfterADay: 11,
  });
});

test('it keeps the words of the latest list alone, and none once the server is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool()]);

  await ctx.advance(3_600_000);

  const listed = await ctx.host.readKindPayloads('mcp.listed');

  await ctx.you().act('mcp.disconnect', { server: 'orchard' });

  const left = await ctx.host.readKindPayloads('mcp.listed');

  expect({
    listed: listed.map((read) => read.kind),
    left: left.map((read) => read.kind),
  }).toStrictEqual({ listed: ['erased', 'present'], left: ['erased', 'erased'] });
});

test('it shows the same tools and the same dropped ones after a restart', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool()]);

  await ctx.advance(3_600_000);

  ctx.server.setTools([buildTool({ name: 'dig' })]);

  await ctx.advance(3_600_000);

  const before = await ctx.readServers();

  await ctx.restart();

  expect({ gone: before[0]?.gone, after: await ctx.readServers() }).toStrictEqual({
    gone: ['water', 'prune'],
    after: before,
  });
});

test('it counts the lists of a day over a restart too', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  for (let hour = 1; hour <= 9; hour += 1) {
    ctx.server.setTools([buildTool({ description: `Prunes tree ${String(hour)}.` })]);

    await ctx.advance(3_600_000);
  }

  await ctx.restart();

  expect(ctx.countListings()).toBe(10);
});

test('it asks a server that changed too often again once the user saves a change to it', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  for (let hour = 1; hour <= 10; hour += 1) {
    ctx.server.setTools([buildTool({ description: `Prunes tree ${String(hour)}.` })]);

    await ctx.advance(3_600_000);
  }

  await ctx.you().act('mcp.connect', {
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    replaces: true,
  });

  await waitForQuiet();

  const [server] = await ctx.readServers();

  expect({ asked: ctx.countListings(), asksAgainAtMs: server?.asksAgainAtMs }).toStrictEqual({
    asked: 11,
    asksAgainAtMs: null,
  });
});

test('it wakes nobody when the tools change', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.advance(3_600_000);

  expect(ctx.steps).toStrictEqual([]);
});

test('it keeps a tool that the server dropped on the list as gone, until the server lists it again', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool()]);

  await ctx.advance(3_600_000);

  const [dropped] = await ctx.readServers();

  ctx.server.setTools([buildTool(), buildTool({ name: 'water' })]);

  await ctx.advance(3_600_000);

  const [back] = await ctx.readServers();

  expect([dropped?.gone, back?.gone]).toStrictEqual([['water'], []]);
});

test('it counts a server as unhealthy from the third failure in a row until a listing works', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setKey('plum-plum-plum-plum');

  await ctx.advance(3_600_000);
  await ctx.advance(60_000);

  const [second] = await ctx.readServers();

  await ctx.advance(120_000);

  const [third] = await ctx.readServers();

  ctx.server.setKey('pear-pear-pear-pear');

  await ctx.advance(240_000);

  const [works] = await ctx.readServers();
  const changes = await ctx.host.readKindPayloads('mcp.health-changed');

  expect({ second, third, works, changes }).toMatchObject({
    second: { isUnhealthy: false, trouble: { reason: 'the server refused the key' } },
    third: {
      isUnhealthy: true,
      trouble: { nextTryAtMs: 4_020_000 },
      tools: [{ name: 'prune' }, { name: 'water' }],
    },
    works: { isUnhealthy: false, trouble: null },
    changes: [
      { payload: { isUnhealthy: true, reason: 'the server refused the key' } },
      { payload: { isUnhealthy: false, reason: null } },
    ],
  });
});

test('it lists a server that the user connects during a pause', async () => {
  const ctx = await setupTest();

  await ctx.you().act('kernel.pause', {});
  await ctx.connect();

  expect(ctx.listTools()).toStrictEqual(['orchard.prune', 'orchard.water']);
});

test("it lists a server where the rules ask, because the user's own connect stands in for their answer", async () => {
  const ctx = await setupTest();

  ctx.asking.add('mcp.list-tools');

  await ctx.connect();

  expect(ctx.listTools()).toStrictEqual(['orchard.prune', 'orchard.water']);
});

test('it offers the tools it knew at once after a restart, and lists the server again', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.restart();

  expect({ tools: ctx.listTools(), listings: ctx.countListings() }).toStrictEqual({
    tools: ['orchard.prune', 'orchard.water'],
    listings: 2,
  });
});

test('it lists a server that speaks the older form, and keeps that form for the calls', async () => {
  const ctx = await setupTest({ speaks: 'older' });

  await ctx.connect();

  const [listed] = await ctx.host.readKindPayloads('mcp.listed');

  expect({ tools: ctx.listTools(), listed }).toMatchObject({
    tools: ['orchard.prune', 'orchard.water'],
    listed: { payload: { protocol: 'older' } },
  });
});

test('it says which tools it left out, and why', async () => {
  const ctx = await setupTest({
    tools: [
      buildTool({ name: 'prune-tree' }),
      buildTool({ name: 'prune.tree' }),
      buildTool({ name: 'prune tree' }),
    ],
  });

  await ctx.connect();

  const [server] = await ctx.readServers();

  expect(server?.leftOut).toStrictEqual([
    {
      name: 'prune.tree',
      reason: 'another tool of the server has the same name but for a dot, a hyphen or a capital',
    },
    {
      name: 'prune tree',
      reason: 'its name must be letters, digits, dots, hyphens and underscores',
    },
  ]);
});
