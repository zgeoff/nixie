import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { seedLostKeyCheck } from '@heynixie/events/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHostPlan } from '../host/start-host.ts';
import type { StartOptions } from '../host/start-host.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import type { ActorRole, AnyFeature, HostPlan } from '../types.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });
  const brokenOrchard = buildTestOrchard({ calls, failsReset: true });

  const store = await createTestStore(listOwnerSchemas([orchard]));

  const clock = manualClock(0);
  const ids = createTestIDs();
  const closes: string[] = [];

  const buildPlan = (
    actors: readonly ActorRole[],
    features: readonly AnyFeature[],
  ): HostPlan<readonly AnyFeature[]> => ({
    store: {
      ...store,
      close: () => {
        closes.push('closed');

        return Promise.resolve();
      },
    },
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    features,
    policy: allowAll,
    policyTimeoutMs: 5000,
    actors,
    outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
    coreSubjects: [],
    bind: () => {},
  });

  const start = async (
    actors: readonly ActorRole[],
    options: StartOptions,
    features: readonly AnyFeature[] = [orchard],
  ) => {
    const started = await startHostPlan(buildPlan(actors, features), options);

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop());
    }

    return started;
  };

  const startOrThrow = async (actors: readonly ActorRole[], options: StartOptions) => {
    const started = await start(actors, options);

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const plantAsOwner = (host: Awaited<ReturnType<typeof startOrThrow>>, name: string) => {
    const owner = host.actors.get('owner');

    if (owner === undefined) {
      throw new Error('the host has no owner');
    }

    return host.capability(owner, ['orchard.plant']).act('orchard.plant', { name });
  };

  return {
    closes,
    plantAsOwner,
    brokenOrchard,
    start,
    startOrThrow,
    readActors: (actors: ReadonlyMap<string, { id: string; label: string }>) =>
      Object.fromEntries(actors),

    // A bad restore, which nothing in nixie does.
    seed: {
      lostActor: (role: string) =>
        store.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx)
            .deleteFrom('kernel_actors')
            .where('role', '=', role)
            .execute();
        }),
      damagedRecord: (text: string) =>
        store.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx)
            .updateTable('kernel_installation')
            .set({ actors: text })
            .execute();
        }),
      lostKeyCheck: () => seedLostKeyCheck(store),
      lostInstallation: () =>
        store.withWriteTransaction(async (tx) => {
          await KERNEL_OWNER.toTables(tx).deleteFrom('kernel_installation').execute();
        }),
    },
  };
}

test('#install records the installation and its actors, and a start reads the same actors back', async () => {
  const ctx = await setupTest();

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  const firstActors = ctx.readActors(installed.actors);

  await installed.stop();

  const started = await ctx.startOrThrow(roles, {});

  expect({ first: firstActors, again: ctx.readActors(started.actors) }).toStrictEqual({
    first: {
      owner: { id: expect.any(String), label: 'Owner' },
      assistant: { id: expect.any(String), label: 'Assistant' },
    },
    again: firstActors,
  });
});

test('#install refuses a store that is already installed, and closes it', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await installed.stop();

  const again = await ctx.start(roles, { mode: 'install' });

  expect({ again, closes: ctx.closes }).toStrictEqual({
    again: {
      kind: 'refused',
      reason: 'already-installed',
      detail: expect.stringMatching(/^installation \S+ exists$/u),
    },
    closes: ['closed', 'closed'],
  });
});

test('#start refuses a store that was never installed, and closes it', async () => {
  const ctx = await setupTest();
  const started = await ctx.start([{ role: 'owner', label: 'Owner' }], {});

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'not-installed',
      detail: 'the store holds no installation; install it first',
    },
    closes: ['closed'],
  });
});

test('#start refuses a store that holds events but neither an installation nor actors, and closes it', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await ctx.plantAsOwner(installed, 'quince');
  await installed.stop();
  await ctx.seed.lostInstallation();
  await ctx.seed.lostActor('owner');

  const started = await ctx.start(roles, {});

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'partial',
      detail:
        'the store holds data but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again',
    },
    closes: ['closed', 'closed'],
  });
});

test('#install refuses a store that holds actors but no installation', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await installed.stop();
  await ctx.seed.lostInstallation();

  const again = await ctx.start(roles, { mode: 'install' });

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'partial',
    detail:
      'the store holds data but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again',
  });
});

test('#install names the cause when a projection cannot rebuild, and leaves no installation', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.start(roles, { mode: 'install' }, [ctx.brokenOrchard]);
  const started = await ctx.start(roles, {});

  expect({ installed, started }).toStrictEqual({
    installed: {
      kind: 'refused',
      reason: 'projection',
      detail: expect.stringContaining('the trees projection could not reset'),
    },
    started: {
      kind: 'refused',
      reason: 'not-installed',
      detail: 'the store holds no installation; install it first',
    },
  });
});

test('#install succeeds on a store where an earlier install failed after migrating', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  await ctx.start(roles, { mode: 'install' }, [ctx.brokenOrchard]);

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  expect(ctx.readActors(installed.actors)).toStrictEqual({
    owner: { id: expect.any(String), label: 'Owner' },
  });
});

test('#install keeps the IDs of imported actors and mints the roles it was not given', async () => {
  const ctx = await setupTest();

  const installed = await ctx.startOrThrow(
    [
      { role: 'owner', label: 'Owner' },
      { role: 'assistant', label: 'Assistant' },
    ],
    {
      mode: 'install',
      importedActors: [{ role: 'owner', id: 'actor-owner-7f3a', label: 'Owner' }],
    },
  );

  expect(ctx.readActors(installed.actors)).toStrictEqual({
    owner: { id: 'actor-owner-7f3a', label: 'Owner' },
    assistant: { id: expect.any(String), label: 'Assistant' },
  });
});

test('#install lets only one of two concurrent installs create the installation', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const results = await Promise.all([
    ctx.start(roles, { mode: 'install' }),
    ctx.start(roles, { mode: 'install' }),
  ]);

  expect(results.map((result) => result.kind)).toIncludeSameMembers(['started', 'refused']);
});

test('#start refuses an active store whose actors are all gone, and closes it', async () => {
  const ctx = await setupTest();

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await ctx.plantAsOwner(installed, 'quince');
  await installed.stop();
  await ctx.seed.lostActor('owner');
  await ctx.seed.lostActor('assistant');

  const started = await ctx.start(roles, {});

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role owner is gone from the store; restore it from a backup, or start with its ID as an imported actor',
    },
    closes: ['closed', 'closed'],
  });
});

test('#start refuses a store that lost only its owner actor, rather than minting a new owner', async () => {
  const ctx = await setupTest();

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await installed.stop();
  await ctx.seed.lostActor('owner');

  const started = await ctx.start(roles, {});

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'actors',
    detail:
      'the actor for the role owner is gone from the store; restore it from a backup, or start with its ID as an imported actor',
  });
});

test('#start restores a lost actor from an imported actor with its original ID', async () => {
  const ctx = await setupTest();

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  const before = ctx.readActors(installed.actors);

  await installed.stop();
  await ctx.seed.lostActor('owner');

  const restored = await ctx.startOrThrow(roles, {
    importedActors: [
      { role: 'owner', id: installed.actors.get('owner')?.id ?? 'missing', label: 'Owner' },
    ],
  });

  expect(ctx.readActors(restored.actors)).toStrictEqual(before);
});

test('#start refuses an imported actor whose ID differs from the stored one, and closes the store', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await installed.stop();

  const started = await ctx.start(roles, {
    importedActors: [{ role: 'owner', id: 'actor-owner-other', label: 'Owner' }],
  });

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the store keeps another ID for the role owner',
    },
    closes: ['closed', 'closed'],
  });
});

test('#start mints an actor for a role new to the distribution and keeps the stored ones', async () => {
  const ctx = await setupTest();

  const installed = await ctx.startOrThrow([{ role: 'owner', label: 'Owner' }], {
    mode: 'install',
  });

  const before = ctx.readActors(installed.actors);

  await installed.stop();

  const started = await ctx.startOrThrow(
    [
      { role: 'owner', label: 'Owner' },
      { role: 'sign-in', label: 'Sign-in' },
    ],
    {},
  );

  expect(ctx.readActors(started.actors)).toStrictEqual({
    ...before,
    'sign-in': { id: expect.any(String), label: 'Sign-in' },
  });
});

test('#start keeps the ID of a role the plan stops declaring, and gives it back once declared again', async () => {
  const ctx = await setupTest();

  const both = [
    { role: 'owner', label: 'Owner' },
    { role: 'helper', label: 'Helper' },
  ];

  const installed = await ctx.startOrThrow(both, { mode: 'install' });

  const before = ctx.readActors(installed.actors);

  await installed.stop();

  const narrowed = await ctx.startOrThrow([{ role: 'owner', label: 'Owner' }], {});

  const narrowedActors = ctx.readActors(narrowed.actors);

  await narrowed.stop();

  const widened = await ctx.startOrThrow(both, {});

  expect({ narrowed: narrowedActors, widened: ctx.readActors(widened.actors) }).toStrictEqual({
    narrowed: Object.fromEntries([...installed.actors].filter(([role]) => role === 'owner')),
    widened: before,
  });
});

test('#start relabels a stored actor whose label the plan changed, and keeps its ID', async () => {
  const ctx = await setupTest();

  const installed = await ctx.startOrThrow([{ role: 'owner', label: 'Owner' }], {
    mode: 'install',
  });

  await installed.stop();

  const started = await ctx.startOrThrow([{ role: 'owner', label: 'Household owner' }], {});

  expect(ctx.readActors(started.actors)).toStrictEqual(
    Object.fromEntries(
      [...installed.actors].map(([role, actor]) => [role, { ...actor, label: 'Household owner' }]),
    ),
  );
});

test.each([
  { name: 'text that is not JSON', text: 'owner,assistant' },
  { name: 'actors with no ID', text: '[{"role":"owner"}]' },
  { name: 'roles alone', text: '["owner"]' },
])(
  '#start refuses an installation whose record of its actors holds $name, and closes the store',
  async (row) => {
    const ctx = await setupTest();

    const roles = [{ role: 'owner', label: 'Owner' }];

    const installed = await ctx.startOrThrow(roles, { mode: 'install' });

    await installed.stop();
    await ctx.seed.damagedRecord(row.text);

    const started = await ctx.start(roles, {});

    expect({ started, closes: ctx.closes }).toStrictEqual({
      started: {
        kind: 'refused',
        reason: 'installation',
        detail:
          "the installation's record of its actors is damaged; restore the store from a backup",
      },
      closes: ['closed', 'closed'],
    });
  },
);

test('#start refuses an installation whose log lost its key check, and closes the store', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await ctx.plantAsOwner(installed, 'quince');
  await installed.stop();
  await ctx.seed.lostKeyCheck();

  const started = await ctx.start(roles, {});

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'key',
      detail:
        "the store's record of its key ring is gone, so nothing could be written to its log; restore the store from a backup",
    },
    closes: ['closed', 'closed'],
  });
});

test('#start refuses to restore a lost actor with an ID the installation never recorded', async () => {
  const ctx = await setupTest();

  const roles = [{ role: 'owner', label: 'Owner' }];

  const installed = await ctx.startOrThrow(roles, { mode: 'install' });

  await installed.stop();
  await ctx.seed.lostActor('owner');

  const started = await ctx.start(roles, {
    importedActors: [{ role: 'owner', id: 'actor-owner-brand-new', label: 'Owner' }],
  });

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'actors',
    detail: 'the imported ID for the role owner is not the one this installation recorded',
  });
});

test('#start opens a store whose lost actor belongs to a role the plan no longer declares', async () => {
  const ctx = await setupTest();

  const installed = await ctx.startOrThrow(
    [
      { role: 'owner', label: 'Owner' },
      { role: 'helper', label: 'Helper' },
    ],
    { mode: 'install' },
  );

  await installed.stop();
  await ctx.seed.lostActor('helper');

  const started = await ctx.startOrThrow([{ role: 'owner', label: 'Owner' }], {});

  expect(ctx.readActors(started.actors)).toStrictEqual(
    Object.fromEntries([...installed.actors].filter(([role]) => role === 'owner')),
  );
});
