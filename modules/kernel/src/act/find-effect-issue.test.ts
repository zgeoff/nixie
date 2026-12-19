import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Effect, PolicyInput } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string };
}

async function setupTest() {
  const seen: PolicyInput[] = [];
  const garden = defineFeature<GardenTables>()({ name: 'garden', subjects: {}, migrations: [] });
  const shed = defineFeature<GardenTables>()({ name: 'shed', subjects: {}, migrations: [] });
  const reported = z.array(z.string()).optional();

  const dig = garden.operation({
    description: 'Digs a bed.',
    input: z.object({ effects: reported }),
    output: z.null(),
    effects: ['garden.dig', 'garden.flood'],
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      ...(input.effects === undefined
        ? {}
        : {
            effects: input.effects.filter((effect): effect is Effect => effect.includes('.')),
          }),
    }),
    describe: () => ({ sentence: 'Dig', fields: [] }),
    apply: () => done(null),
  });

  const unlock = shed.operation({
    description: 'Unlocks the shed.',
    input: z.object({}),
    output: z.null(),
    effects: ['shed.unlock'],
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Unlock', fields: [] }),
    apply: () => done(null),
  });

  const testHost = await startTestHost({
    features: [
      garden.feature({ operations: { 'garden.dig': dig } }),
      shed.feature({ operations: { 'shed.unlock': unlock } }),
    ],
    policy: (_tx, input) => {
      seen.push(input);

      return Promise.resolve({ kind: 'allow', reason: { text: 'yes', credits: [] } });
    },
  });

  return { seen, capability: testHost.capability(['garden.dig', 'shed.unlock']) };
}

test('it gives the policy every effect the operation declares when the call reports none', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.dig', {});

  expect(ctx.seen.at(-1)?.effects).toStrictEqual(['garden.dig', 'garden.flood']);
});

test('it gives the policy every effect the operation declares when the call reports an empty list', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.dig', { effects: [] });

  expect(ctx.seen.at(-1)?.effects).toStrictEqual(['garden.dig', 'garden.flood']);
});

test("it gives the policy the call's own effects, with those another feature declares", async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.dig', { effects: ['garden.dig', 'shed.unlock'] });

  expect(ctx.seen.at(-1)?.effects).toStrictEqual(['garden.dig', 'shed.unlock']);
});

test.each(['garden.burn', 'shed.burn', 'barn.unlock'])(
  'it fails a call that reports the undeclared effect %s, and asks no rule',
  async (effect) => {
    const ctx = await setupTest();
    const result = await ctx.capability.act('garden.dig', { effects: [effect] });

    expect({ result, asked: ctx.seen.length }).toStrictEqual({
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason: `garden.dig reported the effect ${effect}, which no operation that may report it declares`,
      },
      asked: 0,
    });
  },
);
