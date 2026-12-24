import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { buildTestCapabilities } from '../test-utils/build-test-capabilities.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { Feature, Scope, TableFacts } from '../types.ts';

interface PorchScope extends Scope {
  readonly name: 'porch';
  readonly tables: object;
  readonly subjects: never;
}

async function setupTest() {
  const opened = await createTestStore([]);

  const store = { ...opened, close: () => Promise.resolve() };

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  await createInstallation(store, {
    ...opening,
    build: () => ({ plan: buildTestPlan({ features: [] }), imports: [] }),
  });

  // A service whose each use installs a name beside operations: <feature>.rang.
  const bells = buildTestService({
    key: 'bells',
    listRowNames: (uses) => uses.map((installed) => `${installed.feature}.rang`),
  });

  const porchKit = defineFeature<object>()({
    name: 'porch',
    subjects: {},
    migrations: [],
    uses: { bell: bells.buildUse<PorchScope>() },
  });

  const porch = porchKit.feature({ operations: {} });

  return {
    bells: bells.service,
    porch,
    start: async (features: readonly Feature[], capabilities: TableFacts) => {
      const started = await startInstalledHost(store, {
        ...opening,
        features,
        services: [bells.service],
        capabilities,
      });

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop({ graceMs: 0 }));
      }

      return started.kind === 'started' ? { kind: 'started' } : started;
    },
  };
}

test('#startHost takes a table with a row for a name that a service use installs', async () => {
  const ctx = await setupTest();

  const table = buildTestCapabilities([], []);

  const started = await ctx.start([ctx.porch], { ...table, rows: [...table.rows, 'porch.rang'] });

  expect(started).toStrictEqual({ kind: 'started' });
});

test('#startHost refuses a table without a row for a name that a service use installs, by name', async () => {
  const ctx = await setupTest();
  const started = await ctx.start([ctx.porch], buildTestCapabilities([], []));

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'the capabilities table has no row for porch.rang',
  });
});

test('#startHost refuses a row for a name of a feature that is not installed, by name', async () => {
  const ctx = await setupTest();

  const table = buildTestCapabilities([], []);

  const started = await ctx.start([], { ...table, rows: [...table.rows, 'porch.rang'] });

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'capabilities',
    detail: 'it has a row for porch.rang, which nothing installs',
  });
});

test('#startHost takes the table a test host builds, with a row for each name a service use installs', async () => {
  const ctx = await setupTest();
  const started = await ctx.start([ctx.porch], buildTestCapabilities([ctx.porch], [ctx.bells]));

  expect(started).toStrictEqual({ kind: 'started' });
});
