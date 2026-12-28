import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { seedLostKeyCheck } from '@heynixie/events/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import type { Store } from '../core-tier/types.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { Feature } from '../types.ts';
import { createInstallation } from './create-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });
  const brokenOrchard = buildTestOrchard({ calls, failsReset: true });

  const store = await createTestStore(listOwnerSchemas([orchard]));

  const closes: string[] = [];

  const kept: Store = {
    ...store,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const platform = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock: manualClock(0),
    ids: createTestIDs(),
  };

  const start = async (roles: Record<string, string>) => {
    const started = await startInstalledHost(kept, { ...platform, roles, features: [orchard] });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop({ graceMs: 0 }));
    }

    return started;
  };

  const startOrThrow = async (roles: Record<string, string>) => {
    const started = await start(roles);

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
    create: (roles: Record<string, string>, features: readonly Feature[] = [orchard]) =>
      createInstallation(kept, {
        ...platform,
        roles,
        build: () => ({ plan: buildTestPlan({ features }) }),
      }),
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

test('#start refuses a store that was never installed, and closes it', async () => {
  const ctx = await setupTest();
  const started = await ctx.start({ owner: 'Owner' });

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

  await ctx.create({ owner: 'Owner' });

  const installed = await ctx.startOrThrow({ owner: 'Owner' });

  await ctx.plantAsOwner(installed, 'quince');
  await installed.stop({ graceMs: 0 });
  await ctx.seed.lostInstallation();
  await ctx.seed.lostActor('owner');

  const started = await ctx.start({ owner: 'Owner' });

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'partial',
      detail:
        'the store holds data but no installation. Keep the file and check its contents before installing at a new path',
    },
    closes: ['closed', 'closed', 'closed'],
  });
});

test('#createInstallation refuses a store that holds actors but no installation', async () => {
  const ctx = await setupTest();

  await ctx.create({ owner: 'Owner' });
  await ctx.seed.lostInstallation();

  const again = await ctx.create({ owner: 'Owner' });

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'partial',
    detail:
      'the store holds data but no installation. Keep the file and check its contents before installing at a new path',
  });
});

test('#createInstallation names the cause when a projection cannot rebuild, and leaves the store staged', async () => {
  const ctx = await setupTest();
  const created = await ctx.create({ owner: 'Owner' }, [ctx.brokenOrchard]);
  const started = await ctx.start({ owner: 'Owner' });

  expect({ created, started }).toStrictEqual({
    created: {
      kind: 'refused',
      reason: 'projection',
      detail: expect.stringContaining('the trees projection could not reset'),
    },
    started: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'installation stopped before activation. Keep the staged file and retry the install at a new path',
    },
  });
});

test('#createInstallation lets only one of two concurrent creates make the installation', async () => {
  const ctx = await setupTest();

  const results = await Promise.all([
    ctx.create({ owner: 'Owner' }),
    ctx.create({ owner: 'Owner' }),
  ]);

  expect(results.map((result) => result.kind)).toIncludeSameMembers(['created', 'refused']);
});

test('#start refuses an active store whose actors are all gone, and closes it', async () => {
  const ctx = await setupTest();

  const roles = { owner: 'Owner', assistant: 'Assistant' };

  await ctx.create(roles);
  await ctx.seed.lostActor('owner');
  await ctx.seed.lostActor('assistant');

  const started = await ctx.start(roles);

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role owner is gone from the store; restore the store from a backup',
    },
    closes: ['closed', 'closed'],
  });
});

test('#start refuses a store that lost only its owner actor, rather than minting a new owner', async () => {
  const ctx = await setupTest();

  const roles = { owner: 'Owner', assistant: 'Assistant' };

  await ctx.create(roles);
  await ctx.seed.lostActor('owner');

  const started = await ctx.start(roles);

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'actors',
    detail: 'the actor for the role owner is gone from the store; restore the store from a backup',
  });
});

test('#start keeps the ID of a role the plan stops declaring, and gives it back once declared again', async () => {
  const ctx = await setupTest();

  const both = { owner: 'Owner', helper: 'Helper' };

  await ctx.create(both);

  const first = await ctx.startOrThrow(both);

  const before = ctx.readActors(first.actors);

  await first.stop({ graceMs: 0 });

  const narrowed = await ctx.startOrThrow({ owner: 'Owner' });

  const narrowedActors = ctx.readActors(narrowed.actors);

  await narrowed.stop({ graceMs: 0 });

  const widened = await ctx.startOrThrow(both);

  expect({ narrowed: narrowedActors, widened: ctx.readActors(widened.actors) }).toStrictEqual({
    narrowed: Object.fromEntries(Object.entries(before).filter(([role]) => role === 'owner')),
    widened: before,
  });
});

test('#start relabels a stored actor whose label the plan changed, and keeps its ID', async () => {
  const ctx = await setupTest();

  await ctx.create({ owner: 'Owner' });

  const first = await ctx.startOrThrow({ owner: 'Owner' });

  const before = ctx.readActors(first.actors);

  await first.stop({ graceMs: 0 });

  const started = await ctx.startOrThrow({ owner: 'Household owner' });

  expect(ctx.readActors(started.actors)).toStrictEqual(
    Object.fromEntries(
      Object.entries(before).map(([role, actor]) => [role, { ...actor, label: 'Household owner' }]),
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

    await ctx.create({ owner: 'Owner' });
    await ctx.seed.damagedRecord(row.text);

    const started = await ctx.start({ owner: 'Owner' });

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

test('#start refuses conflicting IDs for a retired role even when the owner matches', async () => {
  const ctx = await setupTest();
  const created = await ctx.create({ owner: 'Owner' });

  invariant(created.kind === 'created');

  const owner = created.actors['owner'];

  invariant(owner);

  await ctx.seed.damagedRecord(
    JSON.stringify([
      { role: 'owner', id: owner.id },
      { role: 'helper', id: 'a' },
      { role: 'helper', id: 'b' },
    ]),
  );

  const started = await ctx.start({ owner: 'Owner' });

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail: "the installation's record of its actors is damaged; restore the store from a backup",
  });
});

test('#start refuses an installation whose log lost its key check, and closes the store', async () => {
  const ctx = await setupTest();

  await ctx.create({ owner: 'Owner' });

  const installed = await ctx.startOrThrow({ owner: 'Owner' });

  await ctx.plantAsOwner(installed, 'quince');
  await installed.stop({ graceMs: 0 });
  await ctx.seed.lostKeyCheck();

  const started = await ctx.start({ owner: 'Owner' });

  expect({ started, closes: ctx.closes }).toStrictEqual({
    started: {
      kind: 'refused',
      reason: 'key',
      detail:
        "the store's record of its key ring is gone, so nothing could be written to its log; restore the store from a backup",
    },
    closes: ['closed', 'closed', 'closed'],
  });
});

test('#start opens a store whose lost actor belongs to a role the plan no longer declares', async () => {
  const ctx = await setupTest();

  await ctx.create({ owner: 'Owner', helper: 'Helper' });

  const first = await ctx.startOrThrow({ owner: 'Owner', helper: 'Helper' });

  const before = ctx.readActors(first.actors);

  await first.stop({ graceMs: 0 });
  await ctx.seed.lostActor('helper');

  const started = await ctx.startOrThrow({ owner: 'Owner' });

  expect(ctx.readActors(started.actors)).toStrictEqual(
    Object.fromEntries(Object.entries(before).filter(([role]) => role === 'owner')),
  );
});
