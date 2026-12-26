import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import { buildTestPost } from '../sends/test-utils/build-test-post.ts';
import type { Outside } from '../sends/test-utils/build-test-post.ts';
import { createTestIDs } from './create-test-ids.ts';
import { manualClock } from './manual-clock.ts';
import { buildTestPlan } from './start-installed-host.ts';
import { startManualHost } from './start-manual-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

async function setupTest(sends: 'running' | 'held' = 'running') {
  const store = await createTestStore([]);

  const clock = manualClock(0);
  const rounds: number[] = [];
  const stops: boolean[] = [];
  const kit = defineFeature()({ name: 'garden', subjects: {}, migrations: [] });

  const garden = kit.feature({
    operations: {},
    workers: [
      kit.worker({
        name: 'water',
        everyMs: 1000,
        work: (context) => {
          rounds.push(context.atMs);
          stops.push(context.signal.aborted);

          return Promise.resolve({ nextAtMs: context.atMs + 500 });
        },
      }),
    ],
  });

  const outside: Outside = {
    asked: [],
    answer: () => Promise.resolve({ kind: 'page', text: 'Sow in April' }),
  };

  const plan = buildTestPlan({ features: [garden, buildTestPost(outside)] });

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock,
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  await createInstallation(
    { ...store, close: () => Promise.resolve() },
    { ...opening, build: () => ({ plan, imports: [] }) },
  );

  const installation = await openInstallation(store, {
    ...opening,
    rootKeyTexts: [],
    beforeUpgrade: null,
    endUpgrade: null,
  });

  invariant(installation.kind === 'opened', 'the installation opens');

  const started = await startManualHost(installation, plan, sends);

  invariant(started.kind === 'started', 'the host starts');

  onTestFinished(async () => {
    await started.host.stop({ graceMs: 0 });
  });

  const log = openEventLog({
    keyRing: opening.keyRing,
    ids: opening.ids,
    projections: [],
    inMemory: [],
  });

  return {
    started,
    clock,
    rounds,
    stops,
    outside,
    actors: installation.actors,
    readKinds: () =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 100 });

        return events.map((event) => event.kind);
      }),
  };
}

test('it runs a worker only when asked, at the time on the clock', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(5000);

  const nextAtMs = await ctx.started.runWorker('garden.water');

  expect({ nextAtMs, rounds: ctx.rounds }).toStrictEqual({ nextAtMs: 5500, rounds: [5000] });
});

test('it tells the round of a worker that its host is stopping', async () => {
  const ctx = await setupTest();

  await ctx.started.runWorker('garden.water', AbortSignal.abort());

  expect(ctx.stops).toStrictEqual([true]);
});

test('it refuses to run a worker that no feature has', async () => {
  const ctx = await setupTest();

  await expect(ctx.started.runWorker('garden.weed')).rejects.toThrow(
    'no worker is named garden.weed',
  );
});

test.each([
  { sends: 'running', asked: ['https://garden.test/peas'] },
  { sends: 'held', asked: [] },
] as const)('it attempts $asked with its sends $sends', async (row) => {
  const ctx = await setupTest(row.sends);

  await ctx.started.host
    .capability(ctx.actors.owner, ['post.fetch'])
    .act('post.fetch', { url: 'https://garden.test/peas' }, { waitForOutcomeMs: 0 });

  await waitForQuiet();

  expect(ctx.outside.asked).toStrictEqual([...row.asked]);
});

test('it leaves a worker failing when a pause keeps its round from running', async () => {
  const ctx = await setupTest();

  await ctx.started.failWorker('garden.water', 'the can leaks');
  await ctx.started.failWorker('garden.water', 'the can leaks');

  await ctx.started.host
    .capability(ctx.actors.owner, ['kernel.pause'])
    .actByName('kernel.pause', {});

  await ctx.started.runWorker('garden.water');

  await waitForQuiet();

  const kinds = await ctx.readKinds();

  expect({ rounds: ctx.rounds, last: kinds.at(-1) }).toStrictEqual({
    rounds: [],
    last: 'kernel.action-settled',
  });
});

test('it logs a worker that keeps failing and then works again', async () => {
  const ctx = await setupTest();

  await ctx.started.failWorker('garden.water', 'the can leaks');
  await ctx.started.failWorker('garden.water', 'the can leaks');

  await waitForQuiet();

  await ctx.started.runWorker('garden.water');

  await waitForQuiet();

  const kinds = await ctx.readKinds();

  expect(kinds.filter((kind) => kind.startsWith('kernel.worker-'))).toStrictEqual([
    'kernel.worker-failed',
    'kernel.worker-failing',
    'kernel.worker-recovered',
  ]);
});
