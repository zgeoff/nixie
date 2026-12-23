import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import { createTestIDs } from './create-test-ids.ts';
import { manualClock } from './manual-clock.ts';
import { buildTestPlan } from './start-installed-host.ts';
import { startManualHost } from './start-manual-host.ts';

async function setupTest() {
  const store = await createTestStore([]);

  const clock = manualClock(0);
  const rounds: number[] = [];
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });

  const garden = kit.feature({
    operations: {},
    workers: [
      kit.worker({
        name: 'water',
        everyMs: 1000,
        work: (context) => {
          rounds.push(context.atMs);

          return Promise.resolve({ nextAtMs: context.atMs + 500 });
        },
      }),
    ],
  });

  const plan = buildTestPlan({ features: [garden] });

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock,
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  await createInstallation(
    { ...store, close: () => Promise.resolve() },
    { ...opening, build: () => plan, imports: [] },
  );

  const installation = await openInstallation(store, opening);

  invariant(installation.kind === 'opened', 'the installation opens');

  const started = await startManualHost(installation, plan);

  invariant(started.kind === 'started', 'the host starts');

  onTestFinished(async () => {
    await started.host.stop();
  });

  return { started, clock, rounds };
}

test('#startManualHost runs a worker only when asked, at the time on the clock', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(5000);

  const nextAtMs = await ctx.started.runWorker('garden.water');

  expect({ nextAtMs, rounds: ctx.rounds }).toStrictEqual({ nextAtMs: 5500, rounds: [5000] });
});

test('#startManualHost refuses to run a worker that no feature has', async () => {
  const ctx = await setupTest();

  await expect(ctx.started.runWorker('garden.weed')).rejects.toThrow(
    'no worker is named garden.weed',
  );
});
