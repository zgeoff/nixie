import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import { listOperations } from '../authoring/list-operations.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startHost } from '../host/start-host.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { ImportedActor } from '../types.ts';
import { activateImport } from './activate-import.ts';
import { openInstallation } from './open-installation.ts';
import type { OpenedInstallation } from './open-installation.ts';
import { stageImport } from './stage-import.ts';
import { buildTestOrchard } from './test-utils/build-test-orchard.ts';
import { seedStartedSend } from './test-utils/seed-started-send.ts';

async function setupTest() {
  const calls = { attempts: 0, probes: 0 };
  const orchard = buildTestOrchard({ calls, failsReset: false });

  const store = await createTestStore(listOwnerSchemas([orchard]));

  const clock = manualClock(0);
  const ids = createTestIDs();
  const closes: string[] = [];
  const roles = { owner: 'Owner', assistant: 'Assistant' };

  const hostStore = {
    ...store,
    close: () => {
      closes.push('closed');

      return Promise.resolve();
    },
  };

  const platform = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock,
    ids,
    roles,
  };

  const start = async (mode: 'start' | 'install' = 'start') => {
    const started = await startInstalledHost(hostStore, {
      ...platform,
      mode,
      features: [orchard],
    });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop());
    }

    return started;
  };

  const startOrThrow = async (mode?: 'start' | 'install') => {
    const started = await start(mode);

    if (started.kind !== 'started') {
      throw new Error(`the host did not start: ${JSON.stringify(started)}`);
    }

    return started.host;
  };

  const open = (importedActors: readonly ImportedActor[]) =>
    openInstallation(hostStore, { ...platform, mode: 'stage', importedActors });

  const stageOrThrow = async (importedActors: readonly ImportedActor[]) => {
    const installation = await open(importedActors);

    if (installation.kind === 'refused') {
      throw new Error(`the installation did not open: ${installation.detail}`);
    }

    const staged = await stageImport(installation, { features: [orchard] });

    if (staged.kind !== 'staged') {
      throw new Error(`the import did not stage: ${JSON.stringify(staged)}`);
    }

    return { ...staged, installation };
  };

  // What a conversion runs on: the installation the import staged.
  const startStaged = async (installation: OpenedInstallation<string>) => {
    const started = await startHost(installation, {
      features: [orchard],
      capabilities: { rows: listOperations([orchard]).map((operation) => operation.name) },
      policy: allowAll,
      outbox: () => Promise.resolve({ kind: 'delivered' }),
    });

    if (started.kind === 'started') {
      onTestFinished(() => started.host.stop());
    }

    return started;
  };

  const actAsOwner = (
    host: Awaited<ReturnType<typeof startOrThrow>>,
    operation: 'orchard.plant' | 'orchard.post',
    input: unknown,
  ) => {
    const owner = host.actors.get('owner');

    if (owner === undefined) {
      throw new Error('the host has no owner');
    }

    return host.capabilityAllExcept(owner, []).actUnchecked(operation, input);
  };

  return {
    calls,
    closes,
    start,
    startOrThrow,
    stageOrThrow,
    actAsOwner,
    open,
    startStaged,
    startStagedOrThrow: async (installation: OpenedInstallation<string>) => {
      const started = await startStaged(installation);

      if (started.kind !== 'started') {
        throw new Error(`the conversion did not start: ${JSON.stringify(started)}`);
      }

      return started.host;
    },
    activate: (installation: OpenedInstallation<string>) =>
      activateImport(installation, { sourceFingerprint: 'source-41', manifest: {} }),
    importTree: (staged: Awaited<ReturnType<typeof stageOrThrow>>, treeID: string, name: string) =>
      staged.write((tx, log) =>
        importEvents(tx, log, [
          {
            eventID: `event-${treeID}`,
            atMs: 0,
            actorID: 'actor-owner-5c1e',
            kind: 'orchard.tree-planted',
            subject: { type: 'orchard.tree', id: treeID },
            content: { kind: 'present', payload: { name } },
          },
        ]),
      ),
    readTreeNames: () =>
      store.withReadTransaction(async (tx) => {
        const rows = await buildOwner<{ orchard_trees: { tree_id: string; name: string } }>(
          'orchard',
          [],
        )
          .toTables(tx)
          .selectFrom('orchard_trees')
          .select('name')
          .orderBy('name')
          .execute();

        return rows.map((row) => row.name);
      }),
    readSendState: (sendID: string) =>
      store.withReadTransaction(async (tx) => {
        const row = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_sends')
          .select('state')
          .where('send_id', '=', sendID)
          .executeTakeFirstOrThrow();

        return row.state;
      }),

    seed: {
      startedSend: (staged: Awaited<ReturnType<typeof stageOrThrow>>, sendID: string) =>
        staged.write((tx) => seedStartedSend(tx, sendID, 'orchard.post')),
    },
  };
}

test('#stageImport writes the imported actors and appends no event', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
    { role: 'assistant', id: 'actor-assistant-9d02', label: 'Assistant' },
  ]);

  const events = await staged.read((tx, log) => log.read(tx, {}));

  expect({ actors: staged.installation.actors, events }).toStrictEqual({
    actors: {
      owner: { id: 'actor-owner-5c1e', label: 'Owner' },
      assistant: { id: 'actor-assistant-9d02', label: 'Assistant' },
    },
    events: [],
  });
});

test('#start refuses a staged store on a plain start and on every restart, and closes it each time', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([{ role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' }]);

  const first = await ctx.start();
  const again = await ctx.start();
  const install = await ctx.start('install');

  const refusal = {
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  } as const;

  expect({ first, again, install, closes: ctx.closes }).toStrictEqual({
    first: refusal,
    again: refusal,
    install: refusal,
    closes: ['closed', 'closed', 'closed'],
  });
});

test('#openInstallation refuses to stage a store that is already staged', async () => {
  const ctx = await setupTest();

  await ctx.stageOrThrow([]);

  const again = await ctx.open([]);

  expect(again).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail:
      'an install or import staged this store and never finished; move the file aside, then run the install or import again',
  });
});

test('#openInstallation refuses to stage a store that is already installed', async () => {
  const ctx = await setupTest();
  const installed = await ctx.startOrThrow('install');

  await installed.stop();

  const staged = await ctx.open([]);

  expect(staged).toStrictEqual({
    kind: 'refused',
    reason: 'already-installed',
    detail: expect.stringMatching(/^installation \S+ exists$/u),
  });
});

test('#openInstallation stages an import that a kill before its tables leaves refused, not half made', async () => {
  const ctx = await setupTest();

  // The process dies here, with the installation noted and no feature's table made.
  await ctx.open([]);

  const started = await ctx.start();
  const again = await ctx.open([]);

  expect([started, again]).toMatchObject([
    { kind: 'refused', reason: 'staged' },
    { kind: 'refused', reason: 'staged' },
  ]);
});

test('#write refuses once the import is activated', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.activate(staged.installation);

  expect(staged.write(() => Promise.resolve(null))).rejects.toThrowWithMessage(
    Error,
    'the import is no longer staged; start the installation instead',
  );
});

test('#start in conversion mode runs an operation that sends nothing, as the imported owner', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
  ]);

  const host = await ctx.startStagedOrThrow(staged.installation);
  const planted = await ctx.actAsOwner(host, 'orchard.plant', { name: 'quince' });

  expect(planted).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { treeID: expect.any(String) },
    sources: [{ type: 'orchard.tree', id: expect.any(String) }],
  });
});

test('#start in conversion mode answers unreachable for an operation that declares a send, and attempts nothing', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);
  const host = await ctx.startStagedOrThrow(staged.installation);
  const posted = await ctx.actAsOwner(host, 'orchard.post', { text: 'the quince is ripe' });

  expect({ posted, calls: ctx.calls }).toStrictEqual({
    posted: { kind: 'unreachable', operation: 'orchard.post' },
    calls: { attempts: 0, probes: 0 },
  });
});

test('#start in conversion mode leaves a started send as it was, with no sweep and no probe', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.seed.startedSend(staged, 'send-seeded-1');

  const host = await ctx.startStagedOrThrow(staged.installation);

  await host.stop();

  const state = await ctx.readSendState('send-seeded-1');

  expect({ state, calls: ctx.calls }).toStrictEqual({
    state: 'attempting',
    calls: { attempts: 0, probes: 0 },
  });
});

test('#start after activation sweeps the started send that conversion left alone', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.seed.startedSend(staged, 'send-seeded-1');
  await ctx.activate(staged.installation);

  const host = await ctx.startOrThrow();

  await host.stop();

  const state = await ctx.readSendState('send-seeded-1');

  expect(state).toBe('unknown');
});

test('#start refuses conversion mode on an activated store', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stageOrThrow([]);

  await ctx.activate(staged.installation);

  const started = await ctx.startStaged(staged.installation);

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'not-staged',
    detail: 'the import is activated; start the installation instead',
  });
});

test('#start after activation keeps the projection rows that the import folded on the staged store', async () => {
  const ctx = await setupTest();

  const staged = await ctx.stageOrThrow([
    { role: 'owner', id: 'actor-owner-5c1e', label: 'Owner' },
  ]);

  await ctx.importTree(staged, 'tree-imported-1', 'medlar');
  await ctx.activate(staged.installation);

  const host = await ctx.startOrThrow();

  await ctx.actAsOwner(host, 'orchard.plant', { name: 'quince' });

  const names = await ctx.readTreeNames();

  expect(names).toStrictEqual(['medlar', 'quince']);
});
