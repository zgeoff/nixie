import { expect, test } from 'bun:test';
import { z } from 'zod';
import { assemble } from '../assemble.ts';
import { feature } from '../feature.ts';
import { operation } from '../operation.ts';

function setupTest() {
  const calls: string[] = [];

  const count = operation({
    help: 'Count the hives',
    example: {},
    input: z.object({}),
    output: z.number(),
    run: () => {
      calls.push('count');

      return 3;
    },
  });

  const fail = operation({
    help: 'Fail on purpose',
    example: {},
    input: z.object({}),
    output: z.number(),
    run: () => {
      calls.push('fail');
      throw new Error('smoker is empty');
    },
  });

  const weigh = operation({
    help: 'Weigh a hive, checked by a slow scale',
    example: { hive: 'east' },
    input: z
      .object({ hive: z.string() })
      .refine(async (value) => await Promise.resolve(value.hive !== '')),
    output: z.number(),
    run: () => 12,
  });

  const wait = operation({
    help: 'Wait until the run is cancelled',
    example: {},
    input: z.object({}),
    output: z.string(),
    run: async (_input, ctx) => {
      await new Promise((resolve) => {
        ctx.signal.addEventListener('abort', resolve, { once: true });
      });

      calls.push('wait finished');

      return 'late';
    },
  });

  const big = operation({
    help: 'Return a large count',
    example: {},
    input: z.object({}),
    output: z.bigint(),
    run: () => 9n,
  });

  const apiary = feature('apiary', 'Look after the hives', { count, fail, weigh, wait, big });

  return { apiary, calls };
}

test('it counts each call before it starts, so concurrent calls cannot pass the step limit', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary], limits: { maxSteps: 1 } });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await Promise.all([api.apiary.count({}), api.apiary.count({})]));

  expect({ run, calls: ctx.calls }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: 'step limit',
      steps: [expect.objectContaining({ operation: 'apiary.count', outcome: 'done' })],
    },
    calls: ['count'],
  });
});

test('it refuses a queued concurrent call once an earlier call fails', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary] });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await Promise.all([api.apiary.fail({}), api.apiary.count({})]));

  expect({ run, calls: ctx.calls }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: 'handler failed: smoker is empty',
      steps: [expect.objectContaining({ operation: 'apiary.fail', outcome: 'failed' })],
    },
    calls: ['fail'],
  });
});

test('it records a failed step and halts when an input schema cannot check synchronously', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary] });
  const caught: string[] = [];

  const run = await app.forActor({ id: 'keeper', role: 'owner' }).run(async (api) => {
    try {
      await api.apiary.weigh({ hive: 'east' });
    } catch {
      caught.push('caught');
    }

    return await api.apiary.count({});
  });

  expect({ run, caught, calls: ctx.calls }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: expect.stringMatching(/^dispatch failed:/u),
      steps: [expect.objectContaining({ operation: 'apiary.weigh', outcome: 'failed' })],
    },
    caught: ['caught'],
    calls: [],
  });
});

test('it records a failed step when a held input cannot be copied', async () => {
  const keep = operation({
    help: 'Keep a callback',
    example: { label: 'swarm', onSwarm: null },
    input: z.object({ label: z.string(), onSwarm: z.any() }),
    output: z.string(),
    run: (input) => input.label,
  });

  const alarms = feature('alarms', 'Hive alarms', { keep });
  const app = assemble({ policy: () => 'ask', features: [alarms] });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await api.alarms.keep({ label: 'swarm', onSwarm: () => 'buzz' }));

  expect({ run, pending: app.owner.pending() }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: expect.stringMatching(/^dispatch failed:/u),
      steps: [expect.objectContaining({ operation: 'alarms.keep', outcome: 'failed' })],
    },
    pending: [],
  });
});

test('it waits for the handler in flight before returning a timed-out run', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary], limits: { timeoutMs: 5 } });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await api.apiary.wait({}));

  ctx.calls.push('run returned');

  expect({ run, calls: ctx.calls }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: 'time limit',
      steps: [expect.objectContaining({ operation: 'apiary.wait', outcome: 'done' })],
    },
    calls: ['wait finished', 'run returned'],
  });
});

test('it stops a run whose result is not plain data and keeps its receipts', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary] });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await api.apiary.big({}));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.stringMatching(/^result is not plain data:/u),
    steps: [expect.objectContaining({ operation: 'apiary.big', outcome: 'done' })],
  });
});

test('it records one failed step when a schema throws a value that cannot be shown as text', async () => {
  const odd = operation({
    help: 'Check with a broken scale',
    example: { hive: 'east' },
    input: z.object({ hive: z.string() }).refine(() => {
      throw Object.create(null);
    }),
    output: z.number(),
    run: () => 1,
  });

  const app = assemble({ policy: () => 'allow', features: [feature('scale', 'Scale', { odd })] });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await api.scale.odd({ hive: 'east' }));

  expect({ run, activity: app.owner.activity().length }).toStrictEqual({
    run: {
      kind: 'stopped',
      reason: 'dispatch failed: a value that cannot be shown as text',
      steps: [expect.objectContaining({ operation: 'scale.odd', outcome: 'failed' })],
    },
    activity: 1,
  });
});

test('it records one failed step when describe gets a name that cannot be shown as text', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary] });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await Reflect.apply(api.describe, undefined, [{ toString: 42 }]));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'unknown feature a value that cannot be shown as text',
    steps: [expect.objectContaining({ operation: 'describe', outcome: 'failed' })],
  });
});

test('it stops a run that returns while a call it never awaited is still running', async () => {
  const ctx = setupTest();
  const app = assemble({ policy: () => 'allow', features: [ctx.apiary] });

  const run = await app.forActor({ id: 'keeper', role: 'owner' }).run(async (api) => {
    void api.apiary.wait({});

    return await Promise.resolve(1);
  });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'program returned before its calls finished',
    steps: [expect.objectContaining({ operation: 'apiary.wait', outcome: 'done' })],
  });
});

test('it reports the time limit when a handler blocks past it', async () => {
  const busy = operation({
    help: 'Count slowly',
    example: {},
    input: z.object({}),
    output: z.number(),
    run: () => {
      const untilMs = performance.now() + 30;

      while (performance.now() < untilMs) {
        // blocks the event loop on purpose, so no timer can fire
      }

      return 1;
    },
  });

  const app = assemble({
    policy: () => 'allow',
    features: [feature('slow', 'Slow', { busy })],
    limits: { timeoutMs: 5 },
  });

  const run = await app
    .forActor({ id: 'keeper', role: 'owner' })
    .run(async (api) => await api.slow.busy({}));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'time limit',
    steps: [expect.objectContaining({ operation: 'slow.busy', outcome: 'done' })],
  });
});

test.each(['then', 'constructor', 'prototype', 'toString', 'hasOwnProperty'])(
  'it rejects the operation name %s, which a caller cannot reach',
  (name) => {
    const ctx = setupTest();
    const odd = feature('odd', 'Odd names', { [name]: ctx.apiary.ops.count });

    expect(() => assemble({ policy: () => 'allow', features: [odd] })).toThrow(
      `operation name "odd.${name}" is not allowed`,
    );
  },
);
