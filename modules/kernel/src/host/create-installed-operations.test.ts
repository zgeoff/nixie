import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { ACTION_SETTLED } from '../act/constants.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildMarket, buildStall } from '../test-utils/build-market.ts';
import type { StallSpec } from '../test-utils/build-market.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ServiceContext, UntypedCapability } from '../types.ts';

async function setupTest() {
  const testHost = await startTestHost({
    features: [buildStall({ name: 'kiosk', words: ['greet'] }), buildMarket()],
  });

  const owner = testHost.capability();

  const listOffered = (capability: UntypedCapability) =>
    testHost.host.readPorts((wired) => capability.listOffered(wired));

  return {
    testHost,
    owner,
    open: async (stall: StallSpec) => {
      const opened = await owner.act('market.open', stall);

      invariant(opened.kind === 'done', `the stall ${stall.name} did not open`);
    },
    close: async (stall: StallSpec) => {
      const closed = await owner.act('market.close', stall);

      invariant(closed.kind === 'done', `the stall ${stall.name} did not close`);
    },
    listOffered,
    listNames: async () => {
      const offered = await listOffered(owner);

      return offered.flatMap((entry) =>
        entry.operation.startsWith('kernel.') || entry.operation.startsWith('market.')
          ? []
          : [entry.operation],
      );
    },
  };
}

test('it offers what a brought feature can do from the commit that brings it', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave', 'nodYes'] });

  const offered = await ctx.listOffered(ctx.owner);

  const listed = offered
    .filter((entry) => entry.operation.startsWith('stall.'))
    .map((entry) => [entry.operation, entry.toolName, entry.effects]);

  expect({ names: await ctx.listNames(), listed }).toStrictEqual({
    names: ['kiosk.greet', 'stall.wave', 'stall.nodYes'],
    listed: [
      ['stall.wave', 'stall_wave', ['stall.wave']],
      ['stall.nodYes', 'stall_nodYes', ['stall.nodYes']],
    ],
  });
});

test('it records an action of a brought feature under its own name', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });

  const waved = await ctx.owner.actByName('stall.wave', {});
  const activity = await ctx.owner.act('kernel.activity', {});

  invariant(activity.kind === 'done', 'the activity was not read');

  expect({
    waved,
    recorded: activity.value.records.map((record) => record.operation),
  }).toStrictEqual({
    waved: { kind: 'done', actionID: expect.any(String), value: 'hello', sources: [] },
    recorded: ['market.open', 'stall.wave'],
  });
});

test('it stops offering a brought feature from the commit that takes it away', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });
  await ctx.close({ name: 'stall', words: ['wave'] });

  const gone = await ctx.owner.actByName('stall.wave', {});

  expect({ names: await ctx.listNames(), gone }).toStrictEqual({
    names: ['kiosk.greet'],
    gone: { kind: 'unreachable', operation: 'stall.wave' },
  });
});

test('it finds a brought operation by its tool name only while the feature is there', async () => {
  const ctx = await setupTest();

  const before = ctx.owner.findListing('stall_wave');

  await ctx.open({ name: 'stall', words: ['wave'] });

  const during = ctx.owner.findListing('stall_wave');

  const offered = await ctx.listOffered(ctx.owner);

  await ctx.close({ name: 'stall', words: ['wave'] });

  const after = ctx.owner.findListing('stall_wave');

  expect([before, during, after]).toStrictEqual([
    null,
    ...offered.filter((entry) => entry.operation === 'stall.wave'),
    null,
  ]);
});

test('it finds a fixed operation by its tool name', async () => {
  const ctx = await setupTest();

  const found = ctx.owner.findListing('kiosk_greet');

  const offered = await ctx.listOffered(ctx.owner);

  expect([found]).toStrictEqual(offered.filter((entry) => entry.operation === 'kiosk.greet'));
});

test('it gives the rules the effects of a brought operation from the commit that brings it', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });

  expect(ctx.testHost.host.effects().get('stall.wave')).toStrictEqual(['stall.wave']);
});

test.each([
  ['a feature', 'kiosk', 'kiosk is already the name of a part of nixie'],
  ['the kernel', 'kernel', 'kernel is already the name of a part of nixie'],
  ['a reserved part', 'storage', 'storage is already the name of a part of nixie'],
  ['another brought one', 'stall', 'another brought feature is named stall'],
  [
    'nothing, because it can not be a name',
    'My Stall',
    'its name must be up to 32 lowercase letters and digits, starting with a letter',
  ],
])(
  'it leaves out a brought feature with the name of %s, and says why',
  async (_case, name, why) => {
    const ctx = await setupTest();

    await ctx.open({ name: 'stall', words: ['wave'] });
    await ctx.open({ name, words: ['bow'] });

    expect({ leftOut: ctx.testHost.listLeftOut(), names: await ctx.listNames() }).toStrictEqual({
      leftOut: [{ name, reason: why }],
      names: ['kiosk.greet', 'stall.wave'],
    });
  },
);

test.each([
  [
    'subject',
    'it may have only operations, because whatever else a feature has is set up as nixie starts',
  ],
  ['brings', 'a brought feature may not bring others'],
] as const)('it leaves out a brought feature with a %s, and says why', async (extra, why) => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'], extra });

  expect({ leftOut: ctx.testHost.listLeftOut(), names: await ctx.listNames() }).toStrictEqual({
    leftOut: [{ name: 'stall', reason: why }],
    names: ['kiosk.greet'],
  });
});

test('it leaves out a brought operation that keeps secret fields and sends, and says why', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'], extra: 'secret-send' });

  expect({ leftOut: ctx.testHost.listLeftOut(), names: await ctx.listNames() }).toStrictEqual({
    leftOut: [
      {
        name: 'stall.wave',
        reason:
          'it keeps secret fields and declares a send, whose later checks need its input and result whole',
      },
    ],
    names: ['kiosk.greet'],
  });
});

test('it leaves out a brought operation whose name a server could not give, and says why', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave', 'wave hello'] });

  expect({ leftOut: ctx.testHost.listLeftOut(), names: await ctx.listNames() }).toStrictEqual({
    leftOut: [
      {
        name: 'stall.wave hello',
        reason: 'name it as stall.<action>, in letters, digits, dots, hyphens and underscores',
      },
    ],
    names: ['kiosk.greet', 'stall.wave'],
  });
});

test.each([
  ['one of nixie’s own', 'Kiosk_greet', 'nixie already has the tool name Kiosk_greet'],
  [
    'a bad shape',
    '9lives',
    'its tool name 9lives must be letters, digits and underscores, starting with a letter, at most 64 long',
  ],
])(
  'it leaves out a brought operation whose tool name is %s, and says why',
  async (_case, toolName, why) => {
    const ctx = await setupTest();

    await ctx.open({ name: 'stall', words: ['wave'], toolName });

    expect({ leftOut: ctx.testHost.listLeftOut(), names: await ctx.listNames() }).toStrictEqual({
      leftOut: [{ name: 'stall.wave', reason: why }],
      names: ['kiosk.greet'],
    });
  },
);

test('it offers a brought feature again after a restart', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });

  const restarted = await ctx.testHost.restart([
    buildStall({ name: 'kiosk', words: ['greet'] }),
    buildMarket(),
  ]);

  const waved = await restarted.capability().actByName('stall.wave', {});

  expect(waved).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 'hello',
    sources: [],
  });
});

test('it lets nothing act under the reach entry itself', async () => {
  const ctx = await setupTest();
  const acted = await ctx.owner.actByName('what market brings', {});

  expect(acted).toStrictEqual({ kind: 'unreachable', operation: 'what market brings' });
});

test('it offers only the brought features a use limit lists', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });
  await ctx.open({ name: 'cart', words: ['honk', 'roll'] });

  const limited = ctx.testHost.limitedCapability(
    ['what market brings'],
    [{ type: 'market', in: ['stall', 'cart.honk'] }],
  );

  const rolled = await limited.actByName('cart.roll', {});
  const offered = await ctx.listOffered(limited);

  expect({ names: offered.map((entry) => entry.operation), rolled }).toStrictEqual({
    names: ['stall.wave', 'cart.honk'],
    rolled: { kind: 'unreachable', operation: 'cart.roll' },
  });
});

test('it saves only the permitted brought operations in an action waiting for approval', async () => {
  const held: { context: ServiceContext | null } = { context: null };

  const service = buildTestService({
    key: 'crew',
    start: (_uses, context) => {
      held.context = context;

      return {};
    },
  });

  const ctx = await startTestHost({
    features: [buildMarket()],
    services: [service.service],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'stall.wave' ? 'ask' : 'allow',
        reason: { text: 'Ask before waving.', credits: [] },
      }),
  });

  const owner = ctx.capability();

  const opened = await owner.act('market.open', { name: 'stall', words: ['wave', 'nod', 'smile'] });

  invariant(opened.kind === 'done' && held.context !== null);

  const narrow = held.context.capability(owner.actor.id, ['what market brings'], [], {
    onlyOperations: ['stall.wave', 'stall.nod'],
    onlyUses: [{ type: 'market', in: ['stall.wave', 'stall.smile'] }],
  });

  const asked = await narrow.actByName('stall.wave', {});

  invariant(asked.kind === 'asked');

  const events = await ctx.readOpenedLog();

  const settled = events.find(
    (event) =>
      event.envelope.kind === ACTION_SETTLED && event.envelope.subject.id === asked.actionID,
  );

  expect({
    wave: narrow.origin.mayUse('stall.wave'),
    nod: narrow.origin.mayUse('stall.nod'),
    smile: narrow.origin.mayUse('stall.smile'),
    reach: settled?.envelope.clear['reach'],
  }).toStrictEqual({ wave: true, nod: false, smile: false, reach: ['stall.wave'] });
});

test('it reaches no brought feature from a capability that names only fixed operations', async () => {
  const ctx = await setupTest();

  await ctx.open({ name: 'stall', words: ['wave'] });

  const fixed = ctx.testHost.capability(['kiosk.greet']);

  const waved = await fixed.actByName('stall.wave', {});

  expect(waved).toStrictEqual({ kind: 'unreachable', operation: 'stall.wave' });
});

test('it starts a bringer that brings nothing', async () => {
  const kit = defineFeature()({ name: 'fair', subjects: {}, migrations: [] });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: {}, features: () => [], usableBy: ['you'] })],
  });

  expect(testHost.listLeftOut()).toStrictEqual([]);
});
