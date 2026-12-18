import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { invalid } from '../authoring/invalid.ts';
import { refuse } from '../authoring/refuse.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Effect, PolicyInput } from '../types.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string };
}

async function setupTest() {
  const seen: PolicyInput[] = [];
  const ground = { isFull: false, isFrozen: false, checked: new Array<string>() };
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
    check: (input) => {
      if (input.soil === 'lost') {
        throw new Error('no soil');
      }

      return input.soil === 'frozen' || ground.isFrozen
        ? refuse({ kind: 'frozen' as const })
        : undefined;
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

  const plant = garden.operation({
    description: 'Plants a bed.',
    input: z.object({ bed: z.string(), seeds: z.number() }),
    output: z.object({ ok: z.boolean() }),
    refusal: z.object({ kind: z.literal('full') }),
    check: (input) => {
      ground.checked.push(input.bed);

      if (ground.isFull) {
        return refuse({ kind: 'full' as const });
      }

      return [
        ...(input.bed === 'attic' ? [invalid('bed', 'pick a bed outdoors')] : []),
        ...(input.seeds === 0 ? [invalid(['plan', 'seeds'], 'give some seeds')] : []),
      ];
    },
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Plant',
      fields: [{ label: 'Bed', value: input.bed, edit: { path: ['bed'], kind: 'text' } }],
    }),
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
      garden.feature({ operations: { 'garden.dig': dig, 'garden.plant': plant } }),
      shed.feature({ operations: { 'shed.unlock': unlock } }),
    ],
    policy: (_tx, input) => {
      seen.push(input);

      const kind =
        input.operation === 'garden.plant' && input.check.kind === 'new' ? 'ask' : 'allow';

      return Promise.resolve({ kind, reason: { text: 'so it says', credits: [] } });
    },
  });

  const capability = testHost.capability([
    'garden.dig',
    'garden.plant',
    'shed.unlock',
    'kernel.answer',
    'kernel.questions',
  ]);

  return {
    seen,
    checked: ground.checked,
    capability,
    fillBeds: () => {
      ground.isFull = true;
    },
    freezeGround: () => {
      ground.isFrozen = true;
    },
    askToPlant: async () => {
      const asked = await capability.act('garden.plant', { bed: 'north', seeds: 3 });

      invariant(asked.kind === 'asked', 'planting did not ask');

      const listed = await capability.act('kernel.questions', {});

      invariant(listed.kind === 'done', 'the questions were not read');

      const drawn = listed.value[0]?.description;

      invariant(drawn?.kind === 'drawn', 'the question was not drawn');

      return { questionID: asked.questionID, seenDescriptionVersion: drawn.version };
    },
    readOpenCount: async () => {
      const listed = await capability.act('kernel.questions', {});

      invariant(listed.kind === 'done', 'the questions were not read');

      return listed.value.length;
    },
  };
}

test('it ends the action with the refusal before the policy is asked', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.dig', { effects: [], soil: 'frozen' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'frozen' } });
  expect(ctx.seen).toStrictEqual([]);
});

test('it fails the action when the check throws', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.dig', { effects: [], soil: 'lost' });

  expect(result).toMatchObject({
    kind: 'failed',
    reason: 'the check of garden.dig failed: no soil',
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

test('it returns each issue a check finds, unrecorded, before the policy is asked', async () => {
  const ctx = await setupTest();
  const result = await ctx.capability.act('garden.plant', { bed: 'attic', seeds: 0 });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['bed'], message: 'pick a bed outdoors' },
      { path: ['plan', 'seeds'], message: 'give some seeds' },
    ],
  });

  expect(ctx.seen).toStrictEqual([]);
});

test('it checks a call once, and never again when it is approved as it was', async () => {
  const ctx = await setupTest();
  const question = await ctx.askToPlant();

  ctx.fillBeds();

  const answered = await ctx.capability.act('kernel.answer', { ...question, choice: 'approve' });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });

  expect(ctx.checked).toStrictEqual(['north']);
});

test('it checks the input again when the user edits it, and leaves the question open', async () => {
  const ctx = await setupTest();
  const question = await ctx.askToPlant();

  const invalidEdit = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'attic' }],
  });

  ctx.fillBeds();

  const refusedEdit = await ctx.capability.act('kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['bed'], value: 'south' }],
  });

  expect([invalidEdit, refusedEdit]).toMatchObject([
    {
      value: {
        kind: 'invalid-edit',
        issues: [{ path: ['bed'], message: 'pick a bed outdoors' }],
      },
    },
    { value: { kind: 'not-run', result: { kind: 'refused', refusal: { kind: 'full' } } } },
  ]);

  const open = await ctx.readOpenCount();

  expect(open).toBe(1);
});

test('it returns a replayed step as recorded, with no new check', async () => {
  const ctx = await setupTest();

  const journal = { toolUseID: 'tool-1', operation: 'garden.dig', count: 1 };
  const input = { effects: [], soil: 'soft' as const };

  const first = await ctx.capability.act('garden.dig', input, { journal });

  ctx.freezeGround();

  const replayed = await ctx.capability.act('garden.dig', input, { journal });

  expect([first.kind, replayed.kind]).toStrictEqual(['done', 'done']);
});
