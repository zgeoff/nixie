import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { refuse } from '../authoring/refuse.ts';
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
  const effects = z.array(z.string());
  const soil = z.enum(['soft', 'frozen', 'lost']);

  const dig = garden.operation({
    description: 'Digs a bed.',
    input: z.object({ effects, soil }),
    output: z.object({ ok: z.boolean() }),
    refusal: z.object({ kind: z.literal('frozen') }),
    effects: ['garden.dig', 'garden.flood'],
    precheck: (input) => {
      if (input.soil === 'lost') {
        throw new Error('no soil');
      }

      return input.soil === 'frozen' ? refuse({ kind: 'frozen' as const }) : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      effects: input.effects.filter((effect): effect is Effect => effect.includes('.')),
    }),
    describe: () => ({ sentence: 'Dig', fields: [] }),
    apply: () => done({ ok: true }),
  });

  const unlock = shed.operation({
    description: 'Unlocks the shed.',
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    effects: ['shed.unlock'],
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Unlock', fields: [] }),
    apply: () => done({ ok: true }),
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

  return {
    seen,
    capability: testHost.capability(['garden.dig', 'shed.unlock']),
  };
}

test('it ends the action with the refusal before the policy is asked', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.dig', { effects: [], soil: 'frozen' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'frozen' } });
  expect(ctx.seen).toStrictEqual([]);
});

test('it fails the action when the precheck throws', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.dig', { effects: [], soil: 'lost' });

  expect(result).toMatchObject({
    kind: 'failed',
    reason: 'the precheck of garden.dig failed: no soil',
  });
});

test("it gives the policy the call's own effects, with those another feature declares", async () => {
  const ctx = await setupTest();

  await ctx.capability.act('garden.dig', { effects: ['garden.dig', 'shed.unlock'], soil: 'soft' });

  expect(ctx.seen.at(0)?.effects).toStrictEqual(['garden.dig', 'shed.unlock']);
});

test.each(['garden.burn', 'shed.burn', 'barn.unlock'])(
  'it fails a call that reports the undeclared effect %s',
  async (effect) => {
    const ctx = await setupTest();
    const result = await ctx.capability.act('garden.dig', { effects: [effect], soil: 'soft' });

    expect(result).toMatchObject({
      kind: 'failed',
      reason: `garden.dig reported the effect ${effect}, which no operation that may report it declares`,
    });
  },
);
