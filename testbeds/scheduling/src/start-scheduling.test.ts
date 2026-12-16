import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WriteTx } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { timers } from '@heynixie/scheduling';
import type { Due, DueHandler } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';
import { callProbe } from './call-probe.ts';
import { recordDelivery } from './record-delivery.ts';
import { startScheduling } from './start-scheduling.ts';
import { seedDamagedEvent } from './test-utils/seed-damaged-event.ts';
import { seedStaleStore } from './test-utils/seed-stale-store.ts';

interface ArmInput {
  readonly key: string;
  readonly topic: string;
  readonly dueAtMs: number;
  readonly payload?: Readonly<Record<string, string>>;
}

interface HostOptions {
  readonly schedulingFirst?: boolean;
}

async function setupTest(
  handlers: Readonly<Record<string, DueHandler>>,
  options: HostOptions = {},
) {
  const folder = mkdtempSync(join(tmpdir(), 'scheduling-testbed-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = manualClock(1_800_000_000_000);
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const path = join(folder, 'nixie.db');
  const startHost = () => startScheduling({ path, rootKey, clock, handlers, ...options });

  let running = await startHost();

  onTestFinished(() => running.stop());

  return {
    path,
    clock,
    arm: (timer: ArmInput) => callProbe(running, 'probe.arm', { payload: {}, ...timer }),
    armMany: (list: readonly ArmInput[]) =>
      callProbe(running, 'probe.arm-many', {
        timers: list.map((timer) => ({ payload: {}, ...timer })),
      }),
    cancel: (key: string) => callProbe(running, 'probe.cancel', { key }),
    erase: (key: string) => callProbe(running, 'probe.erase', { key }),
    eraseEvent: (eventID: string) => callProbe(running, 'probe.erase-event', { eventID }),
    readEventIDs: (kind: string) =>
      running
        .history({ limit: 1000 })
        .filter((event) => event.kind === kind)
        .map((event) => event.eventID),
    readTimer: (key: string) => callProbe(running, 'probe.timer', { key }),
    readDeliveries: () => callProbe(running, 'probe.deliveries', {}),
    readKinds: () =>
      running
        .history({ limit: 1000 })
        .map((event) => event.kind)
        .filter((kind) => kind.startsWith('scheduling.')),
    runPass: async () => {
      clock.advance(1000);

      await running.idle();
    },
    restart: async () => {
      await running.stop();

      running = await startHost();
    },

    rebuild: async () => {
      await running.stop();

      seedStaleStore(path);

      running = await startHost();
    },

    damageEvent: async (eventID: string) => {
      await running.stop();

      seedDamagedEvent(path, eventID);

      running = await startHost();
    },
  };
}

test('it leaves a timer pending before its due time', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_005_000 });
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it delivers a due timer once, with attempt 1, and marks it fired', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    payload: { bedID: 'a1' },
  });

  await ctx.runPass();
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_001_000, payload: '{"bedID":"a1"}' },
  ]);

  const timer = await ctx.readTimer('garden/a1');

  expect(timer).toMatchObject({ state: 'fired' });
});

test('it delivers an overdue timer on the first pass with its original due time', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_799_913_600_000 });
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_799_913_600_000, payload: '{}' },
  ]);
});

test('it never delivers a cancelled timer', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.cancel('garden/a1');
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it reports not-pending when cancelling a fired or unknown timer', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  const results = [await ctx.cancel('garden/a1'), await ctx.cancel('garden/unknown')];

  expect(results).toStrictEqual([{ kind: 'not-pending' }, { kind: 'not-pending' }]);
});

test('it cancels a pending timer and reports it', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_005_000 });

  const result = await ctx.cancel('garden/a1');

  expect(result).toStrictEqual({ kind: 'cancelled' });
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

  await ctx.runPass();
  await ctx.runPass();
  await ctx.runPass();

  expect(replaced).toStrictEqual({ kind: 'replaced' });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_002_000, payload: '{"version":"second"}' },
  ]);
});

test('it refuses to re-arm a key that already fired, so a delivery never recurs', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  const again = await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });

  await ctx.runPass();

  expect(again).toStrictEqual({ kind: 'already-fired' });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toHaveLength(1);
});

test('it defers a timer whose handler asks to retry, then delivers it on a later attempt', async () => {
  let open = false;

  const ctx = await setupTest({
    garden: (tx, due) =>
      open ? recordDelivery(tx, due) : { kind: 'retry', reason: 'the gate is locked' },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  const deferred = await ctx.readTimer('garden/a1');

  open = true;

  ctx.clock.advance(59_000);

  await ctx.runPass();

  expect(deferred).toMatchObject({ state: 'pending', attempts: 1, nextTryAtMs: 1_800_000_061_000 });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it keeps delivering other timers while one recipient keeps waiting', async () => {
  const ctx = await setupTest({
    slow: () => ({ kind: 'retry', reason: 'the recipient is busy' }),
    garden: recordDelivery,
  });

  await ctx.armMany(
    Array.from({ length: 150 }, (_, index) => ({
      key: `slow/${index}`,
      topic: 'slow',
      dueAtMs: 1_800_000_000_000,
    })),
  );

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_500 });
  await ctx.runPass();
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_001_500, payload: '{}' },
  ]);

  const timer = await ctx.readTimer('slow/149');

  expect(timer).toMatchObject({ state: 'pending', attempts: 1 });
});

test('it rolls back a throwing handler and records the failure, and other timers in the pass still deliver', async () => {
  const ctx = await setupTest({
    broken: (tx, due) => {
      recordDelivery(tx, due);
      throw new Error('the recipient crashed after writing');
    },
    garden: recordDelivery,
  });

  await ctx.arm({ key: 'broken/b1', topic: 'broken', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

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

  expect(ctx.readKinds()).toContain('scheduling.failed');
});

test('it delivers once on the retry after a handler threw', async () => {
  let failNext = true;

  const ctx = await setupTest({
    garden: (tx, due) => {
      recordDelivery(tx, due);

      if (failNext) {
        failNext = false;
        throw new Error('the recipient crashed after writing');
      }

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  ctx.clock.advance(59_000);

  await ctx.runPass();
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it never lets a handler that returns a promise consume its timer', async () => {
  const handlers: Record<string, DueHandler> = {};

  // The type refuses a handler that returns a promise; a plain JavaScript caller can still pass one.
  Object.defineProperty(handlers, 'garden', {
    enumerable: true,
    value: (tx: WriteTx, due: Due) => Promise.resolve(recordDelivery(tx, due)),
  });

  const ctx = await setupTest(handlers);

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);

  const timer = await ctx.readTimer('garden/a1');

  expect(timer).toMatchObject({ state: 'pending', attempts: 1 });
});

test('it leaves a timer whose topic has no handler pending and untried', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'orchard/o1', topic: 'orchard', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();
  await ctx.runPass();

  const timer = await ctx.readTimer('orchard/o1');

  expect(timer).toStrictEqual({
    topic: 'orchard',
    dueAtMs: 1_800_000_000_000,
    nextTryAtMs: 1_800_000_000_000,
    attempts: 0,
    state: 'pending',
  });
});

test('it keeps the new timer when a handler re-arms its own key, and delivers that one later', async () => {
  const ctx = await setupTest({
    garden: (tx, due) => {
      recordDelivery(tx, due);

      if (due.dueAtMs === 1_800_000_000_000) {
        timers.at(tx, { key: due.key, topic: due.topic, dueAtMs: 1_800_000_010_000, payload: {} });
      }

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  ctx.clock.advance(9000);

  await ctx.runPass();
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((delivery) => delivery.dueAtMs)).toStrictEqual([
    1_800_000_000_000, 1_800_000_010_000,
  ]);
});

test('it appends no fired event when a handler cancels its own timer', async () => {
  const ctx = await setupTest({
    garden: (tx, due) => {
      timers.cancel(tx, due.key);

      return { kind: 'done' };
    },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  expect(ctx.readKinds()).toStrictEqual(['scheduling.set', 'scheduling.cancelled']);
});

test('it forgets a timer whose events are erased, so it never fires', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.erase('garden/a1');
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);

  const timer = await ctx.readTimer('garden/a1');

  expect(timer).toBeNull();
});

test('it keeps a timer payload out of the store files, and delivery still opens it', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({
    key: 'garden/a1',
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    payload: { note: 'Prune the quince by the north wall' },
  });

  const files = [ctx.path, `${ctx.path}-wal`, `${ctx.path}-shm`].filter((file) => existsSync(file));
  const leaks = files.filter((file) => readFileSync(file).includes('quince by the north wall'));

  await ctx.runPass();

  expect({ files, leaks }).toStrictEqual({ files: expect.arrayContaining([ctx.path]), leaks: [] });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    {
      key: 'garden/a1',
      attempt: 1,
      dueAtMs: 1_800_000_001_000,
      payload: '{"note":"Prune the quince by the north wall"}',
    },
  ]);
});

test('it keeps a cancelled timer gone after a rebuild when the cancellation is erased', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.cancel('garden/a1');

  const [cancelledID] = ctx.readEventIDs('scheduling.cancelled');

  invariant(cancelledID !== undefined);

  await ctx.eraseEvent(cancelledID);

  const live = await ctx.readTimer('garden/a1');

  await ctx.rebuild();
  await ctx.runPass();

  const rebuilt = await ctx.readTimer('garden/a1');

  expect({ live, rebuilt }).toStrictEqual({ live: null, rebuilt: null });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it never fires a timer again after a rebuild when its fired event is erased', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.runPass();

  const [firedID] = ctx.readEventIDs('scheduling.fired');

  invariant(firedID !== undefined);

  await ctx.eraseEvent(firedID);

  const live = await ctx.readTimer('garden/a1');

  await ctx.rebuild();
  await ctx.runPass();

  const rebuilt = await ctx.readTimer('garden/a1');

  expect({ live, rebuilt }).toStrictEqual({ live: null, rebuilt: null });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toHaveLength(1);
});

test('it keeps a replaced timer gone after a rebuild when the replacement is erased', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_002_000 });

  const [, replacementID] = ctx.readEventIDs('scheduling.set');

  invariant(replacementID !== undefined);

  await ctx.eraseEvent(replacementID);

  const live = await ctx.readTimer('garden/a1');

  await ctx.rebuild();
  await ctx.runPass();

  const rebuilt = await ctx.readTimer('garden/a1');

  expect({ live, rebuilt }).toStrictEqual({ live: null, rebuilt: null });

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([]);
});

test('it keeps the replacement after a rebuild when the replaced set is erased', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_009_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });

  const [replacedID] = ctx.readEventIDs('scheduling.set');

  invariant(replacedID !== undefined);

  await ctx.eraseEvent(replacedID);

  const live = await ctx.readTimer('garden/a1');

  await ctx.rebuild();

  const rebuilt = await ctx.readTimer('garden/a1');

  const pending = {
    topic: 'garden',
    dueAtMs: 1_800_000_001_000,
    nextTryAtMs: 1_800_000_001_000,
    attempts: 0,
    state: 'pending',
  };

  expect({ live, rebuilt }).toStrictEqual({ live: pending, rebuilt: pending });
});

test('it drops a deferred timer both live and after a rebuild when the deferral is erased', async () => {
  const ctx = await setupTest({ garden: () => ({ kind: 'retry', reason: 'the shed is locked' }) });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_001_000 });
  await ctx.runPass();

  const [deferredID] = ctx.readEventIDs('scheduling.deferred');

  invariant(deferredID !== undefined);

  await ctx.eraseEvent(deferredID);

  const live = await ctx.readTimer('garden/a1');

  await ctx.rebuild();

  const rebuilt = await ctx.readTimer('garden/a1');

  expect({ live, rebuilt }).toStrictEqual({ live: null, rebuilt: null });
});

test.each([
  ['scheduling first in the plan, handlers in one order', true, ['garden', 'orchard']],
  ['scheduling last in the plan, handlers in the other order', false, ['orchard', 'garden']],
])('it delivers in the same order with %s', async (_case, schedulingFirst, topicOrder) => {
  const handlers = Object.fromEntries(topicOrder.map((topic) => [topic, recordDelivery]));

  const ctx = await setupTest(handlers, { schedulingFirst });

  await ctx.arm({ key: 'orchard/o1', topic: 'orchard', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a2', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_799_999_999_000 });
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries.map((delivery) => delivery.key)).toStrictEqual([
    'garden/a1',
    'garden/a2',
    'orchard/o1',
  ]);
});

test('it keeps a pending timer and its retry state across a restart', async () => {
  let open = false;

  const ctx = await setupTest({
    garden: (tx, due) =>
      open ? recordDelivery(tx, due) : { kind: 'retry', reason: 'the gate is locked' },
  });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  open = true;

  await ctx.restart();

  ctx.clock.advance(59_000);

  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 2, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);
});

test('it backs off a handler that returns a malformed result, and still delivers others in the pass', async () => {
  const handlers: Record<string, DueHandler> = { garden: recordDelivery };

  // The type refuses a malformed result; a plain JavaScript handler can still return one.
  Object.defineProperty(handlers, 'broken', {
    enumerable: true,
    value: (tx: WriteTx, due: Due) => {
      recordDelivery(tx, due);

      return { kind: 'retry' };
    },
  });

  const ctx = await setupTest(handlers);

  await ctx.arm({ key: 'broken/b1', topic: 'broken', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();
  const timer = await ctx.readTimer('broken/b1');

  expect(deliveries).toStrictEqual([
    { key: 'garden/a1', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  expect(timer).toMatchObject({ state: 'pending', attempts: 1, nextTryAtMs: 1_800_000_061_000 });
});

test('it backs off a timer whose set event cannot be opened, and still delivers others in the pass', async () => {
  const ctx = await setupTest({ garden: recordDelivery });

  await ctx.arm({ key: 'garden/a1', topic: 'garden', dueAtMs: 1_800_000_000_000 });
  await ctx.arm({ key: 'garden/a2', topic: 'garden', dueAtMs: 1_800_000_000_000 });

  const [damagedID] = ctx.readEventIDs('scheduling.set');

  invariant(damagedID !== undefined);

  await ctx.damageEvent(damagedID);
  await ctx.runPass();

  const deliveries = await ctx.readDeliveries();
  const timer = await ctx.readTimer('garden/a1');

  expect(deliveries).toStrictEqual([
    { key: 'garden/a2', attempt: 1, dueAtMs: 1_800_000_000_000, payload: '{}' },
  ]);

  expect(timer).toMatchObject({
    state: 'pending',
    attempts: 1,
    nextTryAtMs: expect.toBeWithin(1_800_000_060_000, 1_800_000_061_001),
  });

  expect(ctx.readKinds()).toContain('scheduling.failed');
});
