import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildMarket } from './build-market.ts';
import { capabilityAllExcept } from './capability-all-except.ts';
import { startTestHost } from './start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const weed = kit.operation({
    description: 'Weeds the garden.',
    input: z.object({ rows: z.number() }),
    output: z.number(),
    impact: () => changes,
    describe: () => ({ sentence: 'Weed the garden.', fields: [] }),
    apply: (_tx, input) => done(input.rows),
  });

  const garden = kit.feature({ operations: { 'garden.sow': weed, 'garden.weed': weed } });
  const market = buildMarket();
  const features = [garden, market] as const;

  const testHost = await startTestHost({ features });

  return { host: testHost.host, features, owner: { id: 'owner', label: 'Owner' } };
}

test('#capabilityAllExcept types act by every operation but the excluded ones', async () => {
  const ctx = await setupTest();

  const capability = capabilityAllExcept(ctx.host, ctx, ctx.owner, ['garden.sow']);

  const result = await capability.act('garden.weed', { rows: 2 });

  expectTypeOf<Parameters<typeof capability.act>[0]>().toEqualTypeOf<
    | 'garden.weed'
    | 'market.open'
    | 'market.close'
    | 'kernel.answer'
    | 'kernel.withdraw'
    | 'kernel.mark-seen'
    | 'kernel.list-proposals'
    | 'kernel.questions'
    | 'kernel.activity'
    | 'kernel.result'
    | 'kernel.forget'
    | 'kernel.actors'
    | 'kernel.pause'
    | 'kernel.resume'
    | 'kernel.status'
  >();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 2,
    sources: [],
    changed: '',
  });
});

test('#capabilityAllExcept answers an excluded operation as unreachable', async () => {
  const ctx = await setupTest();

  const capability = capabilityAllExcept(ctx.host, ctx, ctx.owner, ['garden.sow']);

  const result = await capability.actByName('garden.sow', { rows: 2 });

  expect(result).toStrictEqual({ kind: 'unreachable', operation: 'garden.sow' });
});

test('#capabilityAllExcept reaches what a feature brings', async () => {
  const ctx = await setupTest();

  const capability = capabilityAllExcept(ctx.host, ctx, ctx.owner, []);

  await capability.act('market.open', { name: 'stall', words: ['wave'] });

  const waved = await capability.actByName('stall.wave', {});

  expect(waved).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 'hello',
    sources: [],
  });
});
