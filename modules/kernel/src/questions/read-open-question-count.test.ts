import { expect, expectTypeOf, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyScope, AttemptContext, QuestionID, ReadTx } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'b' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed.',
    input: z.object({ seeds: z.string(), bedID: z.string().optional() }),
    output: z.object({ seeds: z.string() }),
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      ...(input.bedID === undefined ? {} : { uses: [{ type: 'garden.bed', id: input.bedID }] }),
    }),
    describe: (input) => ({ sentence: `Plant ${input.seeds}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ seeds: input.seeds })),
  });

  const garden = kit.feature({
    operations: { 'garden.plant': plant },
    projections: [
      kit.projection({
        name: 'beds',
        version: '1',
        kinds: ['garden.bed-dug'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [garden],
    startMs: 1_000_000,
    policy: (_wired, input) => {
      if (input.operation === 'garden.plant' && input.check.kind === 'new') {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before planting', credits: [] },
          expiresAtMs: 1_060_000,
        });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  return {
    digBed: () =>
      testHost.write(garden, async (tx) => {
        const bed = tx.newSubject('garden.bed');

        await tx.append({ kind: 'garden.bed-dug', subject: bed });

        return bed;
      }),
    askToPlant: (bedID: string) =>
      testHost
        .capability(undefined, { cause: [{ type: 'garden.bed', id: bedID }] })
        .act('garden.plant', { seeds: 'carrots' }),
    askToPlantIn: (bedID: string) =>
      testHost.capability().act('garden.plant', { seeds: 'carrots', bedID }),
    forgetBed: (bedID: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.bed', id: bedID })),
    readOpenQuestionIDs: async () => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      return listed.kind === 'done' ? listed.value.map((question) => question.id) : [];
    },
    reject: (questionID: QuestionID) =>
      testHost.capability().act('kernel.answer', {
        questionID,
        choice: 'reject',
        seenDescriptionVersion: null,
      }),
    expireDue: async () => {
      testHost.clock.advance(120_000);

      await testHost.runWorker('kernel.due');
    },
    countFor: (bedID: string) =>
      testHost.read(garden, (tx) => tx.readOpenQuestionCount({ type: 'garden.bed', id: bedID })),
    countForeign: (bedID: string) =>
      testHost.read(garden, (tx) => tx.readOpenQuestionCount({ type: 'shed.tool', id: bedID })),
  };
}

test('#readOpenQuestionCount counts the open questions of actions whose cause names the subject, and no others', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();
  const south = await ctx.digBed();

  await ctx.askToPlant(north.id);
  await ctx.askToPlant(north.id);
  await ctx.askToPlant(south.id);

  const count = await ctx.countFor(north.id);

  expect(count).toBe(2);
});

test('#readOpenQuestionCount counts the open question of an action that uses the subject', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlantIn(north.id);

  const count = await ctx.countFor(north.id);

  expect(count).toBe(1);
});

test('#readOpenQuestionCount leaves out a question that is no longer open', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);
  await ctx.forgetBed(north.id);

  const count = await ctx.countFor(north.id);

  expect(count).toBe(0);
});

test('#readOpenQuestionCount leaves out a question once it is answered', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);

  const [questionID] = await ctx.readOpenQuestionIDs();

  invariant(questionID !== undefined, 'the held plant raised a question');

  await ctx.reject(questionID);

  const count = await ctx.countFor(north.id);

  expect(count).toBe(0);
});

test('#readOpenQuestionCount leaves out a question once it expired', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);
  await ctx.expireDue();

  const count = await ctx.countFor(north.id);

  expect(count).toBe(0);
});

test("#readOpenQuestionCount refuses a subject that is not one of the feature's own", async () => {
  const ctx = await setupTest();

  expect(ctx.countForeign('tool-1')).rejects.toThrow(
    "garden may count only the questions its own subjects caused, not shed.tool's",
  );
});

test("#readOpenQuestionCount keeps a feature's read transaction usable where any feature's is", () => {
  interface Shed {
    readonly name: 'shed';
    readonly tables: Record<string, never>;
    readonly subjects: 'shed.tool';
  }

  expectTypeOf<ReadTx<Shed>>().toExtend<ReadTx<AnyScope>>();
  expectTypeOf<AttemptContext<Shed>['read']>().toExtend<AttemptContext['read']>();
});
