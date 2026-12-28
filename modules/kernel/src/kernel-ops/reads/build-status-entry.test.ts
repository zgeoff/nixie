import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { buildTestCourier } from '../../sends/test-utils/build-test-courier.ts';
import { buildMarket } from '../../test-utils/build-market.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import { buildTestOrchard } from '../test-utils/build-test-orchard.ts';

async function setupTest() {
  // The recipients whose mail the policy can't rule on now, and whether the store takes writes.
  const faults = { unruled: new Set<string | undefined>(), isDiskFull: false };

  // Commits once, just before the next write.
  const next: { commitFirst: (() => Promise<unknown>) | null } = { commitFirst: null };
  const mailInput = z.object({ to: z.string() });

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Dig.', fields: [] }),
    apply: async (tx) => {
      await tx.append({ kind: 'garden.dug', subject: tx.newSubject('garden.bed') });

      return done(null);
    },
  });

  const garden = kit.feature({
    operations: { 'garden.dig': dig },
    inMemory: [
      {
        name: 'garden-beds',
        kinds: ['garden.dug'],
        apply: () => {
          throw new Error('the index is full of turnip-7');
        },
        forget: () => {},
        clear: () => {},
      },
    ],
  });

  const courier = buildTestCourier({
    deliver: () => Promise.resolve('msg-1'),
    look: () => Promise.resolve({ kind: 'missing' }),
    file: () => Promise.resolve(),
    requests: [],
    looks: [],
  });

  const hookErrors: unknown[] = [];

  const testHost = await startTestHost({
    onCommitHookError: (error) => {
      hookErrors.push(error);
    },
    features: [buildMarket(), garden, courier],
    scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
    policy: (_wired, input) =>
      input.check.kind === 'attempt' &&
      faults.unruled.has(mailInput.safeParse(input.input).data?.to)
        ? Promise.reject(new Error('the rules table was busy with turnip-7'))
        : Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  });

  const write = testHost.store.withWriteTransaction;

  Object.assign(testHost.store, {
    withWriteTransaction: async (work: Parameters<typeof write>[0]) => {
      const commitFirst = next.commitFirst;

      next.commitFirst = null;

      await commitFirst?.();

      return faults.isDiskFull ? Promise.reject(new Error('the disk is full')) : write(work);
    },
  });

  const owner = testHost.capability();

  return {
    ...testHost,
    faults,
    next,
    owner,

    // Queues a mail and returns once its first attempt was judged.
    mail: async (to: string) => {
      const mailed = await owner.act('courier.mail', { to }, { waitForOutcomeMs: 0 });

      invariant(mailed.kind === 'sending', `the mail ended ${mailed.kind}`);

      await waitForQuiet();

      return mailed.actionID;
    },
    advance: async (durationMs: number) => {
      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
    readFailing: async () => {
      const status = await owner.act('kernel.status', {});

      invariant(status.kind === 'done', `the status read ended ${status.kind}`);

      return status.value.failing;
    },
  };
}

test('it lists each feature nixie left out, with the reason, beside the holds', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('market.open', { name: 'stall', words: ['wave'], extra: 'brings' });

  const status = await ctx.owner.act('kernel.status', {});

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [],
      failing: [],
      leftOut: [{ name: 'stall', reason: 'a brought feature may not bring others' }],
      refusedPlaces: [],
    },
  });
});

test('it reads the status of a store with nothing held as no holds', async () => {
  const ctx = await setupTest();
  const status = await ctx.owner.act('kernel.status', {});

  expect(status).toMatchObject({
    kind: 'done',
    value: { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });
});

test('it lists an index in memory at its first failure, until a restart, with known secrets cut', async () => {
  const ctx = await setupTest();

  ctx.clock.advance(5000);

  await ctx.owner.act('garden.dig', {});

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([
    {
      worker: 'garden-beds',
      times: 1,
      sinceMs: 5000,
      reason: 'the index is full of [cut]',
      untilRestart: true,
    },
  ]);
});

test('it lists an index that stops as nixie starts, while it reads the log again', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('garden.dig', {});

  const restarted = await ctx.restart();
  const status = await restarted.capability().act('kernel.status', {});

  expect(status).toMatchObject({
    kind: 'done',
    value: { failing: [{ worker: 'garden-beds', untilRestart: true }] },
  });
});

test('it finishes a forget when a projection throws, and starts with a damaged record beside it', async () => {
  const orchard = buildTestOrchard({ isForgetBroken: true });

  const host = await startTestHost({ features: [orchard], onCommitHookError: () => {} });

  const running = { host };

  const readFailing = async () => {
    const status = await running.host.capability().act('kernel.status', {});

    invariant(status.kind === 'done', `the status read ended ${status.kind}`);

    return status.value.failing;
  };

  const [pear, plum] = await host.write(orchard, async (tx) => [
    await tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
    await tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
  ]);

  invariant(pear !== undefined && plum !== undefined, 'both trees were planted');

  const forgotten = await host
    .capability()
    .act('kernel.forget', { subject: { type: 'orchard.tree', id: pear.subject.id } });

  const failing = await readFailing();

  await seedDamagedPayload(host.store, plum.eventID);

  running.host = await host.restart([buildTestOrchard({ isForgetBroken: true })]);

  const broken = await readFailing();

  running.host = await running.host.restart([buildTestOrchard({ isForgetBroken: false })]);

  const fixedBesideDamage = await readFailing();

  const entry = {
    worker: 'orchard.trees',
    times: 1,
    sinceMs: 0,
    reason: expect.any(String),
    needsRebuild: true as const,
  };

  const damagedIndex = {
    ...entry,
    worker: 'orchard.index',
    reason: expect.stringContaining(plum.eventID),
  };

  expect({ forgotten: forgotten.kind, failing, broken, fixedBesideDamage }).toStrictEqual({
    forgotten: 'done',
    failing: [{ ...entry, reason: expect.stringContaining('no such tree') }],
    broken: [entry, damagedIndex],
    fixedBesideDamage: [{ ...entry, reason: expect.stringContaining(plum.eventID) }, damagedIndex],
  });
});

test('it lists a missing table projection after a forget until the projection returns', async () => {
  const orchard = buildTestOrchard({ isForgetBroken: false });

  const host = await startTestHost({ features: [orchard] });

  const pear = await host.write(orchard, (tx) =>
    tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
  );

  const without = await host.restart([
    { ...buildTestOrchard({ isForgetBroken: false }), projections: [] },
  ]);

  const forgotten = await without
    .capability()
    .act('kernel.forget', { subject: { type: 'orchard.tree', id: pear.subject.id } });

  const status = await without.capability().act('kernel.status', {});
  const back = await without.restart([buildTestOrchard({ isForgetBroken: false })]);
  const later = await back.capability().act('kernel.status', {});

  const read = { kind: 'done' as const, actionID: expect.any(String), sources: [] };

  const waiting = {
    worker: 'orchard.trees',
    times: 1,
    sinceMs: 0,
    reason: expect.any(String),
    needsRebuild: true as const,
  };

  expect({ forgotten: forgotten.kind, status, later }).toStrictEqual({
    forgotten: 'done',
    status: { ...read, value: { holds: [], failing: [waiting], leftOut: [], refusedPlaces: [] } },
    later: { ...read, value: { holds: [], failing: [], leftOut: [], refusedPlaces: [] } },
  });
});

test('it rebuilds a returning projection after a forget with a damaged record beside it', async () => {
  const orchard = buildTestOrchard({ isForgetBroken: false });

  const host = await startTestHost({ features: [orchard], onCommitHookError: () => {} });

  const [pear, plum] = await host.write(orchard, async (tx) => [
    await tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
    await tx.append({ kind: 'orchard.planted', subject: tx.newSubject('orchard.tree') }),
  ]);

  invariant(pear !== undefined && plum !== undefined, 'both trees were planted');

  await seedDamagedPayload(host.store, plum.eventID);

  const without = await host.restart([
    { ...buildTestOrchard({ isForgetBroken: false }), projections: [] },
  ]);

  const forgotten = await without
    .capability()
    .act('kernel.forget', { subject: { type: 'orchard.tree', id: pear.subject.id } });

  const still = await without.restart([]);
  const back = await still.restart([buildTestOrchard({ isForgetBroken: false })]);
  const status = await back.capability().act('kernel.status', {});

  const damaged = {
    times: 1,
    sinceMs: 0,
    reason: expect.stringContaining(plum.eventID),
    needsRebuild: true as const,
  };

  expect({ forgotten: forgotten.kind, status }).toStrictEqual({
    forgotten: 'done',
    status: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        holds: [],
        failing: [
          { worker: 'orchard.trees', ...damaged },
          { worker: 'orchard.index', ...damaged },
        ],
        leftOut: [],
        refusedPlaces: [],
      },
      sources: [],
    },
  });
});

test('it keeps a send out of the list after one check of the rules that failed', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  await ctx.mail('fern@example.test');

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([]);
});

test('it lists a send whose rules could not be checked twice, since the first time, with known secrets cut', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  const actionID = await ctx.mail('fern@example.test');

  await ctx.advance(30_000);

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([
    {
      worker: 'kernel.sends',
      times: 2,
      sinceMs: 0,
      reason: 'the rules failed: the rules table was busy with [cut]',
      send: { actionID, operation: 'courier.mail' },
    },
  ]);
});

test('it takes a send off the list once the rules are checked, and leaves another that still waits', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test').add('ivy@example.test');

  await ctx.mail('fern@example.test');

  const waiting = await ctx.mail('ivy@example.test');

  await ctx.advance(30_000);

  ctx.faults.unruled.delete('fern@example.test');

  await ctx.advance(120_000);

  const failing = await ctx.readFailing();

  expect(failing.map((entry) => entry.send?.actionID)).toStrictEqual([waiting]);
});

test('it takes the send off the list but keeps its log when the action is forgotten', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  const actionID = await ctx.mail('fern@example.test');

  await ctx.advance(30_000);
  await ctx.owner.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  expect({
    failing: await ctx.readFailing(),
    logged: await ctx.readKindPayloads('kernel.worker-failing'),
  }).toStrictEqual({
    failing: [],
    logged: [expect.objectContaining({ kind: 'present' })],
  });
});

test('it lists the send worker while the store takes no write, and drops it once one goes through', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  await ctx.mail('fern@example.test');

  ctx.faults.unruled.clear();

  ctx.faults.isDiskFull = true;

  await ctx.advance(30_000);
  await ctx.advance(30_000);

  ctx.faults.isDiskFull = false;

  const failing = await ctx.readFailing();

  await ctx.advance(30_000);

  expect({ failing, after: await ctx.readFailing() }).toStrictEqual({
    failing: [{ worker: 'kernel.sends', times: 2, sinceMs: 30_000, reason: 'the disk is full' }],
    after: [],
  });
});

test('it drops an old store error once the store works again, while the send still waits for its rules', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  const actionID = await ctx.mail('fern@example.test');

  ctx.faults.isDiskFull = true;

  await ctx.advance(30_000);
  await ctx.advance(30_000);

  ctx.faults.isDiskFull = false;

  await ctx.advance(30_000);

  const failing = await ctx.readFailing();

  expect(failing).toStrictEqual([
    {
      worker: 'kernel.sends',
      times: 2,
      sinceMs: 0,
      reason: 'the rules failed: the rules table was busy with [cut]',
      send: { actionID, operation: 'courier.mail' },
    },
  ]);
});

test('it keeps a waiting send listed when a pause commits before its rules are checked again', async () => {
  const ctx = await setupTest();

  ctx.faults.unruled.add('fern@example.test');

  const actionID = await ctx.mail('fern@example.test');

  await ctx.advance(30_000);

  ctx.next.commitFirst = () => ctx.owner.act('kernel.pause', {});

  await ctx.advance(120_000);

  const status = await ctx.owner.act('kernel.status', {});

  expect(status).toMatchObject({
    kind: 'done',
    value: {
      holds: [{ subject: { type: 'kernel.everything' } }],
      failing: [{ times: 2, send: { actionID } }],
    },
  });
});
