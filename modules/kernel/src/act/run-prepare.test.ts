import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PrepareContext } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  type GardenScope =
    Parameters<
      NonNullable<Parameters<typeof kit.operation>[0]['prepare']>
    >[1] extends PrepareContext<infer S>
      ? S
      : never;

  const judged: unknown[] = [];
  const prepared: string[] = [];
  const kept: PrepareContext<GardenScope>[] = [];
  const trays: PromiseWithResolvers<string>[] = [];

  const sow = kit.operation({
    description: 'Sows a crop from seedlings that prepare raises.',
    input: z.object({ crop: z.string() }),
    output: z.object({ crop: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Sow ${input.crop}.`, fields: [] }),
    prepare: (input, context) => {
      kept.push(context);
      prepared.push(input.crop);

      const tray = Promise.withResolvers<string>();

      trays.push(tray);

      return tray.promise;
    },
    apply: (_tx, _input, seedlings) => Promise.resolve(done({ crop: seedlings })),
  });

  // Writes only to the store, so it has no prepare.
  const label = kit.operation({
    description: 'Labels a bed.',
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Label ${input.bed}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ bed: input.bed })),
  });

  const garden = kit.feature({ operations: { 'garden.sow': sow, 'garden.label': label } });

  // The operation of each new action's look, in order.
  const looks: string[] = [];

  // Run by the policy's look at commit, after prepare has ended.
  const commitLook = { onLook: () => {} };

  // Run as the kernel reads the first look's ruling, after the policy has answered and before
  // prepare starts.
  const firstLook = { onRead: () => {} };

  const testHost = await startTestHost({
    features: [garden],
    policy: (_wired, input) => {
      if (input.check.kind === 'new') {
        looks.push(input.operation);
      }

      if (input.operation === 'garden.sow' && input.check.kind === 'new') {
        judged.push(input.input);
      }

      if (looks.filter((operation) => operation === input.operation).length === 2) {
        commitLook.onLook();
      }

      return Promise.resolve({
        get kind() {
          queueMicrotask(firstLook.onRead);

          return 'allow' as const;
        },
        reason: { text: 'allowed', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    judged,
    prepared,
    kept,
    sow: (crop: string) => testHost.capability().act('garden.sow', { crop }),
    traysWaiting: () => trays.length,
    sowStoppedBeforePrepare: (crop: string) => {
      const caller = new AbortController();

      firstLook.onRead = () => {
        caller.abort();
      };

      return testHost.capability().act('garden.sow', { crop }, { signal: caller.signal });
    },
    labelStoppedAtCommit: (bed: string) => {
      const caller = new AbortController();

      commitLook.onLook = () => {
        caller.abort();
      };

      return testHost.capability().act('garden.label', { bed }, { signal: caller.signal });
    },
    sowStoppedAtCommit: (crop: string) => {
      const caller = new AbortController();

      commitLook.onLook = () => {
        caller.abort();
      };

      return testHost.capability().act('garden.sow', { crop }, { signal: caller.signal });
    },
    fillTray: (seedlings: string) => trays.shift()?.resolve(seedlings),
    crackTray: (reason: string) => trays.shift()?.reject(new Error(reason)),
    readActionStates: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_actions').select('state').execute(),
      ),
  };
}

test('#act hands apply what prepare made, after the policy judged the input as sent', async () => {
  const ctx = await setupTest();

  const sowing = ctx.sow('leek');

  await waitFor(() => {
    expect(ctx.traysWaiting()).toBe(1);
  });

  ctx.fillTray('leek seedlings');

  const result = await sowing;

  expect({ result, judged: ctx.judged, prepared: ctx.prepared }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      value: { crop: 'leek seedlings' },
      sources: [],
      changed: 'leek',
    },
    judged: [{ crop: 'leek' }, { crop: 'leek' }],
    prepared: ['leek'],
  });
});

test('#act calls no prepare, and answers stopped as not begun, when the stop lands between the ruling and prepare', async () => {
  const ctx = await setupTest();
  const result = await ctx.sowStoppedBeforePrepare('leek');

  expect({ result, prepared: ctx.prepared }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: false },
    prepared: [],
  });
});

test('#act answers stopped as not begun when the caller stops the commit look of an operation with no prepare', async () => {
  const ctx = await setupTest();
  const result = await ctx.labelStoppedAtCommit('north bed');
  const states = await ctx.readActionStates();

  expect({ result, states }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: false },
    states: [],
  });
});

test('#act answers stopped, as begun, when the caller stops during the policy look at commit', async () => {
  const ctx = await setupTest();

  const sowing = ctx.sowStoppedAtCommit('leek');

  await waitFor(() => {
    expect(ctx.traysWaiting()).toBe(1);
  });

  ctx.fillTray('leek seedlings');

  const result = await sowing;
  const states = await ctx.readActionStates();

  expect({ result, states }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: true },
    states: [],
  });
});

test('#act refuses a read through a prepare context once its prepare has ended', async () => {
  const ctx = await setupTest();

  const sowing = ctx.sow('leek');

  await waitFor(() => {
    expect(ctx.traysWaiting()).toBe(1);
  });

  ctx.fillTray('leek seedlings');

  await sowing;

  const late = ctx.kept[0]?.read(() => Promise.resolve('late'));

  await expect(late).rejects.toThrow('a read ran after the prepare of garden.sow ended');
});

test('#act answers failed and records the failure when prepare rejects', async () => {
  const ctx = await setupTest();

  const sowing = ctx.sow('leek');

  await waitFor(() => {
    expect(ctx.traysWaiting()).toBe(1);
  });

  ctx.crackTray('the seed tray cracked');

  const result = await sowing;
  const states = await ctx.readActionStates();

  expect({ result, states }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: expect.stringContaining('the seed tray cracked'),
    },
    states: [{ state: 'failed' }],
  });
});

test('#act answers stopped, as begun, when the host stops during prepare, and the stop ends clean once the prepare ends', async () => {
  const ctx = await setupTest();

  const sowing = ctx.sow('leek');

  await waitFor(() => {
    expect(ctx.traysWaiting()).toBe(1);
  });

  const stopping = ctx.host.stop({ graceMs: 0 });

  const result = await sowing;

  ctx.fillTray('leek seedlings');

  const report = await stopping;
  const states = await ctx.readActionStates();

  expect({ report, result, states }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    result: { kind: 'stopped', hasBegun: true },
    states: [],
  });
});
