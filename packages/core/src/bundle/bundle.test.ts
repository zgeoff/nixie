import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { assemble } from '../assemble.ts';
import { feature } from '../feature.ts';
import { operation } from '../operation.ts';
import type { Decision } from '../types.ts';
import { bundle } from './bundle.ts';

function setupTest(rules: Record<string, Decision>) {
  const plant = z.object({ name: z.string(), bed: z.string() });

  const garden = feature('garden', 'Plants by bed', {
    plant: operation({
      help: 'Plant something in a bed',
      example: { name: 'Kale', bed: 'north' },
      input: plant,
      output: plant,
      run: (input) => input,
    }),
  });

  const shed = feature('shed', 'Tools in the shed', {
    count: operation({
      help: 'Count the tools',
      example: {},
      input: z.object({}),
      output: z.number(),
      run: () => 3,
    }),
  });

  const watering = { intervalDays: 2 };

  // the shed is installed but not exported, so another author cannot reach its handle
  const tools = bundle({ features: [shed], exports: { watering } });
  const yard = bundle({ features: [garden, tools], exports: { garden } });
  const root = bundle({ features: [yard, shed], exports: { garden: yard.exports.garden } });

  const app = assemble({
    policy: (attempt) => rules[attempt.operation] ?? 'deny',
    features: [root],
  });

  return { root, tools, yard, app, caller: app.forActor({ id: 'tester', role: 'owner' }) };
}

test('it flattens nested bundles in declared order with a shared feature once', () => {
  const ctx = setupTest({});

  expect(ctx.root.features.map((item) => item.name)).toStrictEqual(['garden', 'shed']);
});

test('it installs and indexes the operations of a feature no bundle exports', () => {
  const ctx = setupTest({});

  expect(ctx.caller.execute.index).toStrictEqual([
    { feature: 'garden', summary: 'Plants by bed', operations: ['plant'] },
    { feature: 'shed', summary: 'Tools in the shed', operations: ['count'] },
  ]);
});

test('it decides an unexported feature by policy as any other feature', async () => {
  const ctx = setupTest({ 'garden.plant': 'allow', 'shed.count': 'deny' });

  const run = await ctx.caller.run((api) => api.shed.count({}));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'shed.count', outcome: 'denied' })],
  });
});

test('it keeps a caller scope to the operations it names across nested bundles', async () => {
  const ctx = setupTest({ 'garden.plant': 'allow', 'shed.count': 'allow' });
  const guest = ctx.app.forActor({ id: 'guest', role: 'guest' }, ['garden.plant']);

  const run = await guest.run((api) => api.shed.count({}));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'shed.count', outcome: 'failed' })],
  });
});

test('it types the client from every feature of a nested root', () => {
  const ctx = setupTest({});

  type Api = Parameters<Parameters<typeof ctx.caller.run>[0]>[0];

  expectTypeOf<Awaited<ReturnType<Api['garden']['plant']>>>().toEqualTypeOf<{
    name: string;
    bed: string;
  }>();

  expectTypeOf<Awaited<ReturnType<Api['shed']['count']>>>().toEqualTypeOf<number>();
  expectTypeOf<{ name: string }>().not.toExtend<Parameters<Api['garden']['plant']>[0]>();
  expectTypeOf<Api>().not.toHaveProperty('lawn');
});

test('it gives a parent only the exports it forwards', () => {
  const ctx = setupTest({});

  expectTypeOf(ctx.yard.exports).toEqualTypeOf<{
    readonly garden: typeof ctx.root.exports.garden;
  }>();

  expectTypeOf(ctx.yard.exports).not.toHaveProperty('watering');
  expectTypeOf(ctx.tools.exports).toHaveProperty('watering');
});

test('it refuses two different features that share a name when assembled', () => {
  const first = feature('garden', 'First', {});
  const second = feature('garden', 'Second', {});

  expect(() =>
    assemble({ policy: () => 'allow', features: [bundle({ features: [first] }), second] }),
  ).toThrow('assembled twice');
});

test('it refuses a resource that a second bundle declares', () => {
  const store = { close: () => null };
  const notes = bundle({ features: [], resources: [store] });

  expect(() => bundle({ features: [notes], resources: [store] })).toThrow('belongs to one bundle');
});

test('it types a part that carries ops as no bundle', () => {
  const garden = bundle({ features: [] });

  expectTypeOf({ ...garden, ops: {} }).not.toExtend<typeof garden>();
});
