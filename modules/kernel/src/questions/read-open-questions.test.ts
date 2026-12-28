import { expect, expectTypeOf, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyScope, AttemptContext, QuestionID, ReadTx } from '../types.ts';
import { startTestBoard } from './test-utils/start-test-board.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed.',
    input: z.object({ seeds: z.string() }),
    output: z.object({ seeds: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant ${input.seeds}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ seeds: input.seeds })),
  });

  const garden = kit.feature({
    operations: { 'garden.plant': plant },
    projections: [
      kit.projection({
        name: 'beds',
        version: 1,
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
    markSeen: (questionID: QuestionID) =>
      testHost.capability().act('kernel.mark-seen', { questionID }),
    readFor: async (bedID: string) => {
      const open = await testHost.read(garden, (tx) =>
        tx.readOpenQuestions({ type: 'garden.bed', id: bedID }),
      );

      return open.map((question) => ({ id: question.id, seenAtMs: question.seenAtMs }));
    },
    readForeign: (bedID: string) =>
      testHost.read(garden, (tx) => tx.readOpenQuestions({ type: 'shed.tool', id: bedID })),
  };
}

test('#readOpenQuestions lists the open questions of actions whose cause names the subject, and no others', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();
  const south = await ctx.digBed();

  await ctx.askToPlant(north.id);
  await ctx.askToPlant(north.id);
  await ctx.askToPlant(south.id);

  const [first, second] = await ctx.readOpenQuestionIDs();

  invariant(first !== undefined && second !== undefined, 'both held plants raised a question');

  const open = await ctx.readFor(north.id);

  expect(open).toStrictEqual([
    { id: first, seenAtMs: null },
    { id: second, seenAtMs: null },
  ]);
});

test('#readOpenQuestions gives the time a client first showed the card', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);

  const [questionID] = await ctx.readOpenQuestionIDs();

  invariant(questionID !== undefined, 'the held plant raised a question');

  await ctx.markSeen(questionID);

  const open = await ctx.readFor(north.id);

  expect(open).toStrictEqual([{ id: questionID, seenAtMs: 1_000_000 }]);
});

test('#readOpenQuestions keeps a question about a forgotten bed', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);

  const [id] = await ctx.readOpenQuestionIDs();

  invariant(id !== undefined, 'the plant request raised a question');

  await ctx.forgetBed(north.id);

  const open = await ctx.readFor(north.id);

  expect(open).toStrictEqual([{ id, seenAtMs: null }]);
});

test('#readOpenQuestions leaves out a question once it is answered', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);

  const [questionID] = await ctx.readOpenQuestionIDs();

  invariant(questionID !== undefined, 'the held plant raised a question');

  await ctx.reject(questionID);

  const open = await ctx.readFor(north.id);

  expect(open).toStrictEqual([]);
});

test('#readOpenQuestions leaves out a question once it expired', async () => {
  const ctx = await setupTest();
  const north = await ctx.digBed();

  await ctx.askToPlant(north.id);
  await ctx.expireDue();

  const open = await ctx.readFor(north.id);

  expect(open).toStrictEqual([]);
});

test("#readOpenQuestions refuses a subject that is neither the feature's own nor in its action's cause", async () => {
  const ctx = await setupTest();

  await expect(ctx.readForeign('tool-1')).rejects.toThrow(
    "garden may read only the questions its own subjects or its action's cause caused, not shed.tool's",
  );
});

test("#readOpenQuestions keeps a feature's read transaction usable where any feature's is", () => {
  interface Shed {
    readonly name: 'shed';
    readonly tables: Record<string, never>;
    readonly subjects: 'shed.tool';
  }

  expectTypeOf<ReadTx<Shed>>().toExtend<ReadTx<AnyScope>>();
  expectTypeOf<AttemptContext<Shed>['read']>().toExtend<AttemptContext['read']>();
});

test('#readOpenQuestions lists a card by what its action uses, and leaves it out for anything else', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('larkspur');
  const waiting = await ctx.readWaitingOn('left');
  const elsewhere = await ctx.readWaitingOn('right');

  expect({
    waiting: waiting.map((question) => question.actionID),
    elsewhere,
  }).toStrictEqual({ waiting: [actionID], elsewhere: [] });
});
