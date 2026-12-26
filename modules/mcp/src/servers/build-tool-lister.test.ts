import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import type { MCPSettings } from '../create-mcp.ts';
import { buildTool } from '../test-utils/build-tool.ts';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import type { StandInOptions } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';
import { withSignInSites } from '../test-utils/with-sign-in-sites.ts';

async function setupTest(options: Partial<StandInOptions & { settings: MCPSettings }> = {}) {
  const { settings = {}, ...standIn } = options;

  const server = createStandIn({
    key: 'pear-pear-pear-pear',
    tools: [buildTool(), buildTool({ name: 'water' })],
    ...standIn,
  });

  // The works that the rules ask about.
  const asking = new Set<string>();

  const outside = { isSilent: false };

  const ctx = await startOrchardHost({
    findSite: withSignInSites(
      () => (request) => (outside.isSilent ? new Promise(() => {}) : server.answerRequest(request)),
    ),
    policy: (_wired, input) =>
      Promise.resolve({
        kind: asking.has(input.operation) ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      }),
    mcp: { settings },
  });

  return {
    ...ctx,
    server,
    asking,
    outside,
    connect: () => ctx.connectServer(),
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

test('it lists no server again while nothing works', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.advance(24 * 60 * 60_000);

  expect(ctx.countListings()).toBe(1);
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
  await ctx.lookAgain();

  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect({
    asked: ctx.countListings(),
    listed: listed.length,
    news: await ctx.readNews('home'),
  }).toStrictEqual({ asked: 2, listed: 1, news: [] });
});

test('it keeps no record of a listing that gives the same tools in another order', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool({ name: 'water' }), buildTool()]);

  await ctx.lookAgain();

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

  await ctx.lookAgain();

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

test('it takes every change of a server that changes its tools each minute', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  for (let round = 1; round <= 12; round += 1) {
    ctx.server.setTools([buildTool({ description: `Prunes tree ${String(round)}.` })]);

    await ctx.lookAgain();
  }

  const listed = await ctx.host.readKindPayloads('mcp.listed');

  expect(listed).toHaveLength(13);
});

test('it keeps the words of the latest list alone, and none once the server is disconnected', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool()]);

  await ctx.lookAgain();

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

  await ctx.lookAgain();

  ctx.server.setTools([buildTool({ name: 'dig' })]);

  await ctx.lookAgain();

  const before = await ctx.readServers();

  await ctx.restart();

  expect({ gone: before[0]?.gone, after: await ctx.readServers() }).toStrictEqual({
    gone: ['water', 'prune'],
    after: before,
  });
});

test('it wakes nobody when the tools change', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();

  expect(ctx.steps).toStrictEqual([]);
});

test('it keeps a tool that the server dropped on the list as gone, until the server lists it again', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setTools([buildTool()]);

  await ctx.lookAgain();

  const [dropped] = await ctx.readServers();

  ctx.server.setTools([buildTool(), buildTool({ name: 'water' })]);

  await ctx.lookAgain();

  const [back] = await ctx.readServers();

  expect([dropped?.gone, back?.gone]).toStrictEqual([['water'], []]);
});

test('it counts a server as unhealthy from the third failure in a row until a listing works', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.server.setKey('plum-plum-plum-plum');

  await ctx.lookAgain();
  await ctx.advance(60_000);

  const [second] = await ctx.readServers();

  await ctx.advance(120_000);

  const [third] = await ctx.readServers();

  ctx.server.setKey('pear-pear-pear-pear');

  await ctx.advance(240_000);

  const [works] = await ctx.readServers();
  const changes = await ctx.host.readKindPayloads('mcp.health-changed');

  expect({ second, third, works, changes }).toMatchObject({
    second: { isUnhealthy: false, trouble: { reason: 'the server refused the sign-in' } },
    third: {
      isUnhealthy: true,
      trouble: { nextTryAtMs: 480_000 },
      tools: [{ name: 'prune' }, { name: 'water' }],
    },
    works: { isUnhealthy: false, trouble: null },
    changes: [
      { payload: { isUnhealthy: true, reason: 'the server refused the sign-in' } },
      { payload: { isUnhealthy: false, reason: null } },
    ],
  });
});

test('it gives a silent server as long to list its tools as the user set', async () => {
  const ctx = await setupTest({ settings: { listingTimeoutSeconds: 3 } });

  ctx.outside.isSilent = true;

  await ctx.connect();
  await ctx.advance(2999);

  const [waiting] = await ctx.readServers();

  await ctx.advance(1);

  const [over] = await ctx.readServers();

  expect({ waiting: waiting?.trouble, over: over?.trouble }).toMatchObject({
    waiting: null,
    over: { reason: 'the server took more than 3 seconds to list its tools' },
  });
});

test('it lists a server that the user connects during a pause', async () => {
  const ctx = await setupTest();

  await ctx.you().act('kernel.pause', {});
  await ctx.connect();

  expect(ctx.listTools()).toStrictEqual(['orchard.prune', 'orchard.water']);
});

test("it lists a server where the rules ask, because the user's own sign-in stands in for their answer", async () => {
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
