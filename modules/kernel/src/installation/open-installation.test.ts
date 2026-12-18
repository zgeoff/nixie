import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import { startHost } from '../host/start-host.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { openInstallation } from './open-installation.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const clock = manualClock(0);
  const ids = createTestIDs();
  const roles = { you: 'you', assistant: 'the assistant' };
  const platform = { clock, ids, keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)) };

  return {
    store,
    roles,
    platform,

    // An orchard built after its installation, as a distribution builds its features.
    startOrchard: async () => {
      const started = await startHost({
        ...platform,
        store: { ...store, close: () => Promise.resolve() },
        features: [buildTestOrchard({ calls: { attempts: 0, probes: 0 }, failsReset: false })],
        policy: allowAll,
        policyTimeoutMs: 5000,
        actors: Object.entries(roles).map(([role, label]) => ({ role, label })),
        outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
        coreSubjects: [],
        bind: () => {},
      });

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop());
      }

      return started;
    },
  };
}

test('it installs, then reads the same actors on each start, as the host does', async () => {
  const ctx = await setupTest();

  const installed = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: ctx.roles,
    mode: 'install',
  });

  const started = await ctx.startOrchard();
  const opened = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(installed).toStrictEqual({
    kind: 'opened',
    id: expect.any(String),
    actors: {
      you: { id: expect.any(String), label: 'you' },
      assistant: { id: expect.any(String), label: 'the assistant' },
    },
  });

  expect(opened).toStrictEqual(installed);

  expect(started.kind === 'started' && Object.fromEntries(started.host.actors)).toStrictEqual(
    installed.kind === 'opened' && installed.actors,
  );
});

test('it keeps the IDs of imported actors, and gives a role that is new an ID', async () => {
  const ctx = await setupTest();

  const first = await openInstallation(ctx.store, {
    ...ctx.platform,
    roles: { you: 'you' },
    mode: 'install',
    importedActors: [{ role: 'you', id: 'actor-fern-71', label: 'you' }],
  });

  const next = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  expect(first).toMatchObject({ actors: { you: { id: 'actor-fern-71' } } });

  expect(next).toMatchObject({
    actors: { you: { id: 'actor-fern-71' }, assistant: { id: expect.any(String) } },
  });
});

test('it refuses a store with no installation, and one that another key made', async () => {
  const ctx = await setupTest();
  const empty = await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles });

  await openInstallation(ctx.store, { ...ctx.platform, roles: ctx.roles, mode: 'install' });

  const locked = await openInstallation(ctx.store, {
    ...ctx.platform,
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(9)),
    roles: ctx.roles,
  });

  expect([empty, locked]).toMatchObject([
    { kind: 'refused', reason: 'not-installed' },
    { kind: 'refused', reason: 'key' },
  ]);
});
