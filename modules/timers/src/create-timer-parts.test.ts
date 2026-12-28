import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { defineFeature } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { OutsideWaitError } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { createTimerParts } from './create-timer-parts.ts';
import { buildGardenFeature, recordDelivery } from './test-utils/build-garden-feature.ts';
import type { GardenTx } from './test-utils/build-garden-feature.ts';
import { readTimer } from './timers/read-timer.ts';
import type { Due, DueResult, TimerDraft, Timers } from './types.ts';

type Answer = (tx: GardenTx, due: Due, timers: Timers) => Promise<DueResult>;

interface ArmInput {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload?: TimerDraft['payload'];
  readonly subjects?: NonNullable<TimerDraft['subjects']>;
}

async function setupTest(answers: Readonly<Record<string, Answer>>) {
  const faults = {
    isForgetBroken: false,
    afterRollback: (): Promise<unknown> => Promise.resolve(),
  };

  // Each start builds fresh features, as a restarted process would, over the same answers.
  const createFeatures = () => {
    const garden = buildGardenFeature();

    const handlers = Object.fromEntries(
      Object.entries(answers).map(([topic, answer]) => [
        topic,
        garden.handler((tx, due): Promise<DueResult> => answer(tx, due, scheduled.timers)),
      ]),
    );

    const scheduled = createTimerParts({ handlers });

    const timers = {
      ...scheduled.feature,
      workers: scheduled.feature.workers.map((worker) => ({
        ...worker,
        work: (context: Parameters<typeof worker.work>[0]) =>
          worker.work({
            ...context,
            write: async (work) => {
              try {
                return await context.write(work);
              } catch (error) {
                await faults.afterRollback();

                throw error;
              }
            },
          }),
      })),
      projections: scheduled.feature.projections.map((projection) => ({
        ...projection,
        forget: (...given: Parameters<typeof projection.forget>) =>
          faults.isForgetBroken
            ? Promise.reject(new Error('the timers are jammed'))
            : projection.forget(...given),
      })),
    };

    return { garden, scheduled, features: [timers, garden.feature] as const };
  };

  const first = createFeatures();

  const started = await startTestHost({ features: first.features, startMs: 1_800_000_000_000 });

  const live = { testHost: started, built: first };

  return {
    faults,
    clock: started.clock,
    arm: (timer: ArmInput) =>
      live.testHost.write(live.built.scheduled.feature, (tx) =>
        live.built.scheduled.timers.at(tx.wired, { payload: {}, ...timer }),
      ),
    cancel: (key: string) =>
      live.testHost.write(live.built.scheduled.feature, (tx) =>
        live.built.scheduled.timers.cancel(tx.wired, key),
      ),
    damage: (eventID: string) => seedDamagedPayload(started.store, eventID),
    readNext: (key: string, count: number) =>
      live.testHost.read(live.built.scheduled.feature, (tx) =>
        live.built.scheduled.timers.readNext(tx.wired, key, count),
      ),
    readTimer: (key: string) =>
      live.testHost.read(live.built.scheduled.feature, (tx) => readTimer(tx.db, key)),
    readDeliveries: () =>
      live.testHost.read(live.built.garden.feature, (tx) => live.built.garden.readDeliveries(tx)),
    readEvents: (kind: string) =>
      started.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select(['event_id as eventID', 'kind'])
          .where('kind', '=', kind)
          .orderBy('seq')
          .execute(),
      ),
    readKinds: async () => {
      const rows = await started.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('kind')
          .where('kind', 'like', 'timers.%')
          .orderBy('seq')
          .execute(),
      );

      return rows.map((row) => row.kind);
    },
    readSubjects: async () => {
      const rows = await started.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_references')
          .innerJoin('events_log', 'events_log.event_id', 'events_references.event_id')
          .select([
            'events_log.kind',
            'events_references.target_type',
            'events_references.target_id',
          ])
          .where('events_references.role', '=', 'serves')
          .orderBy('events_log.seq')
          .execute(),
      );

      return rows.map((row) => ({ kind: row.kind, target: `${row.target_type}/${row.target_id}` }));
    },
    forget: (subject: SubjectRef) => live.testHost.capability().act('kernel.forget', { subject }),
    eraseTimer: (id: string) =>
      live.testHost.write(live.built.scheduled.feature, (tx) =>
        tx.forget({ type: 'timers.timer', id }),
      ),
    pause: () => live.testHost.capability().act('kernel.pause', {}),
    resume: () => live.testHost.capability().act('kernel.resume', {}),
    readStoreText: () => Buffer.from(started.store.readBytes()).toString('latin1'),
    runWork: async () => {
      live.testHost.clock.advance(1000);

      await live.testHost.runWorker('timers.due-timers');
    },
    restart: async () => {
      live.built = createFeatures();

      live.testHost = await live.testHost.restart(live.built.features);
    },
  };
}

test('it leaves a timer pending before its due time', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_005_000 });
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it gives the one time of a timer that does not repeat, and none once it has fired', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });

  const pending = await ctx.readNext('garden/a1', 3);

  await ctx.runWork();

  const fired = await ctx.readNext('garden/a1', 3);

  expect({ pending, fired }).toStrictEqual({ pending: [1_800_000_001_000], fired: [] });
});

test('it delivers a due timer once, with attempt 1, and marks it fired', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    payload: { bedID: 'a1' },
  });

  await ctx.runWork();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_001_000, payload: '{"bedID":"a1"}' },
  ]);

  const timer = await ctx.readTimer('garden/a1');

  expect(timer?.state).toBe('fired');
});

test('it delivers no due timer while nixie is paused, and delivers it once nixie resumes', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.pause();
  await ctx.runWork();

  const during = await ctx.readDeliveries();

  await ctx.resume();
  await ctx.runWork();

  const after = await ctx.readDeliveries();

  expect({ during: during.length, after: after.length }).toStrictEqual({ during: 0, after: 1 });
});

test('it delivers an overdue timer in its first round with its original due time', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_799_913_600_000 });
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_799_913_600_000, payload: '{}' },
  ]);
});

test('it never delivers a cancelled timer', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.cancel('garden/a1');
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it reports not-pending when cancelling a fired or unknown timer', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const results = [await ctx.cancel('garden/a1'), await ctx.cancel('garden/unknown')];

  expect(results).toStrictEqual([{ kind: 'not-pending' }, { kind: 'not-pending' }]);
});

test('it cancels a pending timer and reports it', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_005_000 });

  const cancelled = await ctx.cancel('garden/a1');

  expect(cancelled).toStrictEqual({ kind: 'cancelled' });
});

test('it replaces a pending timer set again under the same key, so only the new one fires', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    payload: { version: 'first' },
  });

  const replaced = await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_002_000,
    payload: { version: 'second' },
  });

  await ctx.runWork();
  await ctx.runWork();
  await ctx.runWork();

  expect(replaced).toStrictEqual({ kind: 'replaced' });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_002_000, payload: '{"version":"second"}' },
  ]);
});

test('it refuses to re-arm a key that already fired, so a delivery never recurs', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const again = await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });

  await ctx.runWork();

  expect(again).toStrictEqual({ kind: 'already-fired' });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toHaveLength(1);
});

test('it defers a timer whose handler asks to retry, then delivers it on a later attempt', async () => {
  const gate = { open: false };

  const ctx = await setupTest({
    garden: (tx, due) =>
      gate.open
        ? recordDelivery(tx, due)
        : Promise.resolve({ kind: 'retry', reason: 'the gate is locked' }),
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const deferred = await ctx.readTimer('garden/a1');

  gate.open = true;

  ctx.clock.advance(59_000);

  await ctx.runWork();

  expect(deferred).toMatchObject({ state: 'pending', attempts: 1, nextTryAtMs: 1_800_000_061_000 });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it keeps delivering other timers while one recipient keeps waiting', async () => {
  const ctx = await setupTest({
    slow: () => Promise.resolve({ kind: 'retry', reason: 'the recipient is busy' }),
    garden: recordDelivery,
  });

  for (let index = 0; index < 150; index += 1) {
    await ctx.arm({ key: `slow/${index}`, topic: 'slow', dueAtMs: 1_800_000_000_000 });
  }

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_500 });
  await ctx.runWork();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_001_500, payload: '{}' },
  ]);

  const timer = await ctx.readTimer('slow/149');

  expect(timer).toMatchObject({ state: 'pending', attempts: 1 });
});

test('it rolls back a throwing handler and records the failure, and other timers in the same round still deliver', async () => {
  const ctx = await setupTest({
    broken: async (tx, due) => {
      await recordDelivery(tx, due);

      throw new Error('the recipient crashed after writing');
    },
    garden: recordDelivery,
  });

  await ctx.arm({ key: 'broken/b1', topic: 'broken', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  const timer = await ctx.readTimer('broken/b1');

  expect(timer).toMatchObject({
    state: 'pending',
    attempts: 1,
    nextTryAtMs: 1_800_000_061_000,
  });

  const kinds = await ctx.readKinds();

  expect(kinds).toContain('timers.failed');
});

test('it delivers once on the retry after a handler threw', async () => {
  const failure = { next: true };

  const ctx = await setupTest({
    garden: async (tx, due) => {
      await recordDelivery(tx, due);

      if (failure.next) {
        failure.next = false;
        throw new Error('the recipient crashed after writing');
      }

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  ctx.clock.advance(59_000);

  await ctx.runWork();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it leaves a timer whose topic has no handler pending and untried', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'orchard/o1', topic: 'orchard', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();
  await ctx.runWork();

  const timer = await ctx.readTimer('orchard/o1');

  expect(timer).toStrictEqual({
    key: 'orchard/o1',
    topic: 'orchard',
    setEventID: expect.any(String),
    dueAtMs: 1_800_000_000_000,
    nextTryAtMs: 1_800_000_000_000,
    attempts: 0,
    state: 'pending',
    subjects: [],
  });
});

test('it keeps the new timer when a handler re-arms its own key, and delivers that one later', async () => {
  const ctx = await setupTest({
    garden: async (tx, due, timers) => {
      await recordDelivery(tx, due);

      if (due.dueAtMs === 1_800_000_000_000) {
        await timers.at(tx.wired, {
          key: due.key,
          topic: due.topic,
          dueAtMs: 1_800_000_010_000,
          payload: {},
        });
      }

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  ctx.clock.advance(9000);

  await ctx.runWork();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((delivery) => delivery.dueAtMs)).toStrictEqual([
    1_800_000_000_000, 1_800_000_010_000,
  ]);
});

test('it appends no fired event when a handler cancels its own timer', async () => {
  const ctx = await setupTest({
    garden: async (tx, due, timers) => {
      await timers.cancel(tx.wired, due.key);

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual(['timers.set', 'timers.cancelled']);
});

test('it leaves a replacement alone when the old delivery rolls back before the retry is recorded', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  const timer = { key: 'garden/fern', topic: 'garden', dueAtMs: ctx.clock.now() };

  await ctx.arm(timer);

  const [set] = await ctx.readEvents('timers.set');

  invariant(set !== undefined);

  await ctx.damage(set.eventID);

  const dueAtMs = timer.dueAtMs + 3_600_000;

  ctx.faults.afterRollback = () => ctx.arm({ ...timer, dueAtMs });

  await expect(ctx.runWork()).toReject();

  ctx.clock.advance(60_000);

  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();
  const replacement = await ctx.readTimer(timer.key);

  expect(deliveries).toStrictEqual([]);
  expect(replacement).toMatchObject({ attempts: 0, nextTryAtMs: dueAtMs });
});

test('it goes on with the next time after a round that failed', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a2', topic: 'garden', dueAtMs: 1_800_000_002_000 });

  const [damaged] = await ctx.readEvents('timers.set');

  invariant(damaged !== undefined, 'the first arm appended a set event');

  await ctx.damage(damaged.eventID);

  const [failed] = await Promise.allSettled([ctx.runWork()]);

  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect({ failed: failed.status, keys: deliveries.map((delivery) => delivery.key) }).toStrictEqual(
    {
      failed: 'rejected',
      keys: ['garden/a2'],
    },
  );
});

test('it backs off a timer whose set event cannot be opened, and still delivers others in the same round', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a2', topic: 'garden', dueAtMs: 1_800_000_000_000 });

  const [damaged] = await ctx.readEvents('timers.set');

  invariant(damaged !== undefined, 'the first arm appended a set event');

  await ctx.damage(damaged.eventID);

  await expect(ctx.runWork()).toReject();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a2', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  const timer = await ctx.readTimer('garden/a1');

  expect(timer).toMatchObject({
    state: 'pending',
    attempts: 1,
    nextTryAtMs: 1_800_000_061_000,
  });

  const kinds = await ctx.readKinds();

  expect(kinds).toContain('timers.failed');
});

test.each([
  ['handlers in one order', ['garden', 'orchard']],
  ['handlers in the other order', ['orchard', 'garden']],
])('it delivers in due order with %s', async (_case, topicOrder) => {
  const ctx = await setupTest(
    Object.fromEntries(topicOrder.map((topic) => [topic, recordDelivery])),
  );

  await ctx.arm({ key: 'orchard/o1', topic: 'orchard', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a2', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_799_999_999_000 });
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((delivery) => delivery.key)).toStrictEqual([
    'garden/a1',
    'garden/a2',
    'orchard/o1',
  ]);
});

test('it keeps a pending timer and its retry state across a restart', async () => {
  const gate = { open: false };

  const ctx = await setupTest({
    garden: (tx, due) =>
      gate.open
        ? recordDelivery(tx, due)
        : Promise.resolve({ kind: 'retry', reason: 'the gate is locked' }),
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  gate.open = true;

  await ctx.restart();

  ctx.clock.advance(59_000);

  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it delivers a fired timer only once across a restart', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();
  await ctx.restart();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it backs off a handler that returns a malformed result, and still delivers others in the same round', async () => {
  const ctx = await setupTest({
    broken: async (tx, due) => {
      await recordDelivery(tx, due);

      const result: DueResult = { kind: 'retry', reason: 'the gate is locked' };

      Reflect.deleteProperty(result, 'reason');

      return result;
    },
    garden: recordDelivery,
  });

  await ctx.arm({ key: 'broken/b1', topic: 'broken', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  const timer = await ctx.readTimer('broken/b1');

  expect(timer).toMatchObject({
    state: 'pending',
    attempts: 1,
    nextTryAtMs: 1_800_000_061_000,
  });
});

test('it wakes a reader once all the timers due together are delivered, never between two of them', async () => {
  const delivered: string[] = [];
  const seen: number[] = [];
  const garden = buildGardenFeature();

  const scheduled = createTimerParts({
    handlers: {
      garden: garden.handler((tx, due) => {
        delivered.push(due.key);

        return recordDelivery(tx, due);
      }),
    },
  });

  const porch = defineFeature<object>()({ name: 'porch', subjects: {}, migrations: [] });

  const reader = porch.feature({
    operations: {},
    projections: [],
    workers: [
      porch.worker({
        name: 'reader',
        everyMs: 60_000,
        wakesOn: { subjectTypes: ['garden.delivery'] },
        work: () => {
          seen.push(delivered.length);

          return Promise.resolve();
        },
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [scheduled.feature, garden.feature, reader],
    startMs: 1_800_000_000_000,
    workers: 'running',
  });

  await testHost.write(scheduled.feature, async (tx) => {
    for (const key of ['garden/a1', 'garden/b2', 'garden/c3']) {
      await scheduled.timers.at(tx.wired, {
        key,
        topic: 'garden',
        dueAtMs: 1_800_000_001_000,
        payload: {},
      });
    }
  });

  await waitForQuiet();

  testHost.clock.advance(1000);

  await waitForQuiet();
  await waitForQuiet();

  expect(new Set(seen)).toStrictEqual(new Set([0, 3]));
});

test('it delivers a timer that comes due as its set commits, with the clock still', async () => {
  const garden = buildGardenFeature();
  const scheduled = createTimerParts({ handlers: { garden: garden.handler(recordDelivery) } });

  const testHost = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: 1_800_000_000_000,
    workers: 'running',
  });

  await waitForQuiet();

  await testHost.write(scheduled.feature, (tx) =>
    scheduled.timers.at(tx.wired, {
      key: 'garden/a1',
      topic: 'garden',
      dueAtMs: 1_800_000_000_000,
      payload: {},
    }),
  );

  await waitForQuiet();

  const deliveries = await testHost.read(garden.feature, (tx) => garden.readDeliveries(tx));

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it leaves the due timers asleep through a commit that touches no timer, with the clock still', async () => {
  const garden = buildGardenFeature();
  const scheduled = createTimerParts({ handlers: { garden: garden.handler(recordDelivery) } });

  const testHost = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: 1_800_000_000_000,
    workers: 'running',
  });

  await waitForQuiet();

  const statements = testHost.store.recordStatements();

  await testHost.write(garden.feature, (tx) =>
    tx.append({
      kind: 'garden.delivered',
      subject: { type: 'garden.delivery', id: 'b2' },
      references: [],
      payload: { key: 'b2', attempt: 1, dueAtMs: 1_800_000_000_000, payload: {} },
    }),
  );

  await waitForQuiet();

  const timerReads = statements.filter((statement) => statement.sql.includes('timers_timers'));

  expect(timerReads).toStrictEqual([]);
});

test('it records the subjects a timer serves only when you set it', async () => {
  const ctx = await setupTest({
    garden: () => Promise.resolve({ kind: 'retry', reason: 'the gate is locked' }),
  });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    subjects: [{ type: 'garden.delivery', id: 'a1' }],
  });

  await ctx.runWork();
  await ctx.cancel('garden/a1');

  const subjects = await ctx.readSubjects();

  expect(subjects).toStrictEqual([{ kind: 'timers.set', target: 'garden.delivery/a1' }]);
});

test('it keeps a timer payload out of the store bytes, and delivery still opens it', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    payload: { bedID: 'bed-under-the-quince-tree' },
  });

  const storeText = ctx.readStoreText();

  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(storeText).not.toContain('bed-under-the-quince-tree');

  expect(deliveries).toStrictEqual([
    {
      key: 'garden/a1',
      attempt: 1,
      dueAtMs: 1_800_000_000_000,
      payload: '{"bedID":"bed-under-the-quince-tree"}',
    },
  ]);
});

test('it refuses to forget a standalone timer and lets its feature cancel it after restart', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  const subject = { type: 'timers.timer', id: 'garden/a1' };

  await ctx.arm({ key: subject.id, topic: 'garden', dueAtMs: 1_800_000_001_000 });

  const result = await ctx.forget(subject);

  await ctx.restart();

  const cancelled = await ctx.cancel(subject.id);

  await ctx.runWork();

  expect({ result, cancelled, deliveries: await ctx.readDeliveries() }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      sentence: expect.any(String),
      refusal: { code: 'never-forgotten', subject, endedBy: 'timers' },
    },
    cancelled: { kind: 'cancelled' },
    deliveries: [],
  });
});

test('it never fires a timer erased in an earlier store', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    payload: { bedID: 'a1' },
    subjects: [{ type: 'garden.delivery', id: 'a1' }],
  });

  await ctx.arm({ key: 'garden/b2', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.eraseTimer('garden/a1');
  await ctx.runWork();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/b2', attempt: 1, dueAtMs: 1_800_000_001_000, payload: '{}' },
  ]);
});

test('it never fires an erased timer after a restart', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    subjects: [{ type: 'garden.delivery', id: 'a1' }],
  });

  await ctx.eraseTimer('garden/a1');
  await ctx.restart();
  await ctx.runWork();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it erases the retry reason it kept for a timer that was forgotten', async () => {
  const ctx = await setupTest({
    garden: () => Promise.resolve({ kind: 'retry', reason: 'the gate is locked' }),
  });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_000_000,
    subjects: [{ type: 'garden.delivery', id: 'a1' }],
  });

  await ctx.arm({ key: 'garden/b2', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runWork();

  const forgotten = await ctx.eraseTimer('garden/a1');

  const timers = { a1: await ctx.readTimer('garden/a1'), b2: await ctx.readTimer('garden/b2') };

  expect(forgotten).toStrictEqual({ erasedEvents: 2 });

  expect(timers).toStrictEqual({
    a1: undefined,
    b2: expect.objectContaining({ state: 'pending', attempts: 1 }),
  });
});

test('it never delivers a timer whose projection threw during the forget of its subject', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    subjects: [{ type: 'garden.delivery', id: 'a1' }],
  });

  await ctx.arm({ key: 'garden/b2', topic: 'garden', dueAtMs: 1_800_000_001_000 });

  ctx.faults.isForgetBroken = true;

  const forgotten = await ctx.eraseTimer('garden/a1');

  await ctx.runWork();

  const live = await ctx.readDeliveries();

  await ctx.restart();
  await ctx.runWork();

  const restarted = await ctx.readDeliveries();

  expect({
    forgotten,
    live: live.map((delivery) => delivery.key),
    restarted: restarted.map((delivery) => delivery.key),
  }).toStrictEqual({
    forgotten: { erasedEvents: 1 },
    live: ['garden/b2'],
    restarted: ['garden/b2'],
  });
});

test('it backs off a handler whose wait outside the database never settles, still delivers others in the same round, and reports the refused write', async () => {
  const ctx = await setupTest({
    garden: () => new Promise(() => {}),
    lawn: recordDelivery,
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'lawn/b2', topic: 'lawn', dueAtMs: 1_800_000_000_000 });

  const [work] = await Promise.allSettled([ctx.runWork()]);
  const deliveries = await ctx.readDeliveries();
  const timer = await ctx.readTimer('garden/a1');

  expect(deliveries).toStrictEqual([
    { key: 'lawn/b2', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  expect(timer).toMatchObject({
    state: 'pending',
    attempts: 1,
    nextTryAtMs: 1_800_000_061_000,
  });

  expect(work).toMatchObject({
    status: 'rejected',
    reason: { errors: [expect.any(OutsideWaitError)] },
  });
});
