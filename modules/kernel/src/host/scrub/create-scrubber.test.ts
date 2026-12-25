import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { allowAll } from '../../authoring/allow-all.ts';
import { done } from '../../authoring/done.ts';
import type { Store } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { createInstallation } from '../../installation/create-installation.ts';
import { createTestIDs } from '../../test-utils/create-test-ids.ts';
import { manualClock } from '../../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../../test-utils/start-installed-host.ts';
import type { Feature, LogFields, Policy } from '../../types.ts';
import { listOwnerSchemas } from '../list-owner-schemas.ts';

interface GardenTables {
  readonly garden_weedings: { weeding_id: string };
}

interface StartOptions {
  readonly stopTimeoutMs?: number;
  readonly policy?: Policy;

  // Each scrub fails with the next reason, as when a reader holds the log, until none are left.
  readonly scrubFailures?: readonly (string | null)[];

  // The store's close fails with this reason.
  readonly closeFailure?: string;
}

function setupTest() {
  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [
      {
        name: 'create-weedings',
        up: (db) =>
          db.schema
            .createTable('garden_weedings')
            .addColumn('weeding_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const weedings = kit.projection({
    name: 'weedings',
    version: 1,
    kinds: ['garden.weeded'],
    reset: async (db) => {
      await db.deleteFrom('garden_weedings').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('garden_weedings').values({ weeding_id: event.eventID }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('garden_weedings').where('weeding_id', '=', event.eventID).execute();
    },
  });

  const count = kit.operation({
    description: 'Counts the weedings.',
    input: z.object({}),
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the weedings.', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db.selectFrom('garden_weedings').selectAll().execute();

      return done(rows.length);
    },
  });

  type Work = Parameters<typeof kit.worker>[0]['work'];

  const clock = manualClock(0);
  const steps: string[] = [];
  const lines: LogFields[] = [];

  const start = async (doWork: Work, options: StartOptions = {}) => {
    const scrubFailures = [...(options.scrubFailures ?? [])];
    const weeder = kit.worker({ name: 'weeder', everyMs: 60_000, work: doWork });

    const garden = kit.feature({
      operations: { 'garden.count': count },
      projections: [weedings],
      workers: [weeder],
    });

    const features: readonly Feature[] = [garden];

    const store = await createTestStore(listOwnerSchemas(features));

    // One ID source across a restart, as a real host's random IDs never repeat.
    const ids = createTestIDs();

    // A restart keeps the store open, as a process restart keeps the database file.
    const boot = async (mode: 'install' | 'start') => {
      const opening = {
        keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
        clock,
        ids,
        roles: { owner: 'Owner' },
      };

      if (mode === 'install') {
        await createInstallation(
          { ...store, close: () => Promise.resolve() },
          {
            ...opening,
            build: () => ({ plan: buildTestPlan({ features }), imports: [] }),
            importedActors: [{ role: 'owner', id: 'owner', label: 'Owner' }],
          },
        );
      }

      const scrubbing: Store = {
        ...store,
        scrub: async () => {
          const failure = scrubFailures.shift();

          if (failure !== undefined && failure !== null) {
            steps.push('scrub blocked');
            throw new Error(failure);
          }

          await store.scrub();

          steps.push('scrubbed');
        },
        close: () => {
          steps.push('store closed');

          return options.closeFailure === undefined
            ? Promise.resolve()
            : Promise.reject(new Error(options.closeFailure));
        },
      };

      const started = await startInstalledHost(scrubbing, {
        ...opening,
        features,
        policy: options.policy ?? allowAll,
        log: (event, fields) => {
          lines.push({ event, ...fields });
        },
        ...(options.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: options.stopTimeoutMs }),
      });

      if (started.kind !== 'started') {
        throw new Error(`the host did not start: ${JSON.stringify(started)}`);
      }

      onTestFinished(() => started.host.stop({ graceMs: 0 }));

      return started.host;
    };

    const host = await boot('install');

    return {
      host,
      readWeedingCount: () =>
        host.capability({ id: 'owner', label: 'Owner' }, ['garden.count']).act('garden.count', {}),
      stopAndRestart: async () => {
        await host.stop({ graceMs: 0 });

        const next = await boot('start');

        return {
          readWeedingCount: () =>
            next
              .capability({ id: 'owner', label: 'Owner' }, ['garden.count'])
              .act('garden.count', {}),
        };
      },
    };
  };

  return { clock, steps, lines, start };
}

test('#start admits a call while a reader blocks its first scrub', async () => {
  const ctx = setupTest();

  const started = await ctx.start(() => Promise.resolve(), {
    scrubFailures: ['the write-ahead log is busy'],
  });

  const count = await started.readWeedingCount();

  expect(count).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 0,
    sources: [],
  });
});

test('#start retries a scrub a reader blocked, with no call or stop', async () => {
  const ctx = setupTest();

  await ctx.start(() => Promise.resolve(), { scrubFailures: ['the write-ahead log is busy'] });

  await waitFor(() => {
    expect(ctx.steps).toStrictEqual(['scrub blocked', 'scrubbed']);
  });
});

test('#forget scrubs the store once its erasure commits', async () => {
  const ctx = setupTest();
  const forgotten = Promise.withResolvers<undefined>();

  await ctx.start(async (context) => {
    const bed = await context.write(async (tx) => {
      const subject = tx.newSubject('garden.bed');

      await tx.append({ kind: 'garden.weeded', subject, copies: [], payload: {} });

      return subject;
    });

    await context.write((tx) => tx.forget(bed));

    forgotten.resolve(undefined);
  });

  await forgotten.promise;

  await waitFor(() => {
    expect(ctx.steps).toStrictEqual(['scrubbed', 'scrubbed']);
  });
});

test('#forget leaves a scrub a reader blocks pending, and the next retry scrubs it', async () => {
  const ctx = setupTest();
  const forgotten = Promise.withResolvers<undefined>();

  await ctx.start(
    async (context) => {
      const bed = await context.write(async (tx) => {
        const subject = tx.newSubject('garden.bed');

        await tx.append({ kind: 'garden.weeded', subject, copies: [], payload: {} });

        return subject;
      });

      await context.write((tx) => tx.forget(bed));

      forgotten.resolve(undefined);
    },
    { scrubFailures: [null, 'the write-ahead log is busy'] },
  );

  await forgotten.promise;

  await waitFor(() => {
    expect(ctx.steps).toStrictEqual(['scrubbed', 'scrub blocked']);
  });

  ctx.clock.advance(1000);

  await waitFor(() => {
    expect(ctx.steps).toStrictEqual(['scrubbed', 'scrub blocked', 'scrubbed']);
  });
});

test('#start logs a scrub that a reader still blocks at its retry', async () => {
  const ctx = setupTest();

  await ctx.start(() => Promise.resolve(), {
    scrubFailures: ['the write-ahead log is busy', 'the write-ahead log is still busy'],
  });

  await waitFor(() => {
    expect(ctx.lines).toContainEqual({
      event: 'kernel.worker_failed',
      worker: 'kernel.scrub',
      error: 'Error',
    });
  });
});

test('#forget logs a scrub that a reader keeps blocking once, and again after a scrub succeeds between', async () => {
  const ctx = setupTest();

  await ctx.start(
    async (context) => {
      const bed = await context.write(async (tx) => {
        const subject = tx.newSubject('garden.bed');

        await tx.append({ kind: 'garden.weeded', subject, copies: [], payload: {} });

        return subject;
      });

      await context.write((tx) => tx.forget(bed));
    },
    {
      scrubFailures: [
        null,
        'the log is busy',
        'the log is still busy',
        'the log is busy a third time',
        null,
        'the log is busy again',
        'the log is busy again, still',
      ],
    },
  );

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.steps).toStrictEqual([
      'scrubbed',
      'scrub blocked',
      'scrub blocked',
      'scrub blocked',
      'scrubbed',
      'scrub blocked',
      'scrub blocked',
    ]);
  });

  expect(ctx.lines).toStrictEqual([
    { event: 'kernel.worker_failed', worker: 'kernel.scrub', error: 'Error' },
    { event: 'kernel.worker_recovered', worker: 'kernel.scrub' },
    { event: 'kernel.worker_failed', worker: 'kernel.scrub', error: 'Error' },
  ]);
});

test('#start scrubs the store again before it admits a call, after a stop whose scrub a reader blocked', async () => {
  const ctx = setupTest();

  const policy: Policy = () => {
    ctx.steps.push('judged');

    return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
  };

  const started = await ctx.start(() => Promise.resolve(), {
    policy,
    scrubFailures: [null, 'the write-ahead log is busy'],
  });

  const restarted = await started.stopAndRestart();

  await restarted.readWeedingCount();

  expect(ctx.steps).toStrictEqual([
    'scrubbed',
    'scrub blocked',
    'store closed',
    'scrubbed',
    'judged',
    'judged',
  ]);
});
