import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Answer, Ruling } from '../types.ts';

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

  const garden = kit.feature({ operations: { 'garden.plant': plant } });

  // The policy gives each question a minute from when it was asked.
  const testHost = await startTestHost({
    features: [garden],
    startMs: 1_000_000,
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.operation === 'garden.plant' && input.check.kind === 'new'
          ? {
              kind: 'ask',
              reason: { text: 'ask before planting', credits: [] },
              expiresAtMs: input.atMs + 60_000,
            }
          : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const owner = testHost.capability();

  return {
    clock: testHost.clock,
    askToPlant: async () => {
      const asked = await owner.act('garden.plant', { seeds: 'carrots' });

      invariant(asked.kind === 'asked', 'the policy asks before planting');

      return asked;
    },
    answer: (input: Omit<Answer, 'seenDescriptionVersion'>) =>
      owner.act('kernel.answer', { seenDescriptionVersion: null, ...input }),
    readOpen: async () => {
      const listed = await owner.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the owner may list questions');

      return listed.value.map((question) => ({
        shortID: question.shortID,
        expiry: question.expiry,
        laterUntilMs: question.laterUntilMs,
      }));
    },
    readLaterNotices: () =>
      testHost.notices.flatMap((notice) => (notice.later === undefined ? [] : [notice.later])),
    readResultNotices: () => testHost.notices.map((notice) => notice.result),
    readPutOffPayloads: () => testHost.readKindPayloads('kernel.question-put-off'),
    deliverDue: () => testHost.runWorker('kernel.due'),
    forgetAction: (actionID: string) =>
      owner.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
  };
}

test('it puts a question off, keeps it open and tells the asker with the note word for word', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  const answered = await ctx.answer({
    questionID: asked.questionID,
    choice: 'later',
    laterUntilMs: 1_200_000,
    note: 'After the frost, please.',
  });

  await ctx.deliverDue();

  expect({
    answered,
    open: await ctx.readOpen(),
    notices: ctx.readLaterNotices(),
  }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'later', untilMs: 1_200_000 },
      sources: [
        { type: 'kernel.question', id: asked.questionID },
        { type: 'kernel.action', id: asked.actionID },
      ],
    },
    open: [
      {
        shortID: asked.shortID,
        expiry: { atMs: 1_260_000, source: 'policy' },
        laterUntilMs: 1_200_000,
      },
    ],
    notices: [
      {
        shortID: asked.shortID,
        untilMs: 1_200_000,
        isBack: false,
        note: 'After the frost, please.',
      },
    ],
  });
});

test('it tells the asker again once a put-off question is back, and gives it a fresh time to answer', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  await ctx.answer({ questionID: asked.questionID, choice: 'later', laterUntilMs: 1_200_000 });
  await ctx.deliverDue();

  ctx.clock.advance(200_000);

  await ctx.deliverDue();

  ctx.clock.advance(50_000);

  await ctx.deliverDue();

  expect({ notices: ctx.readLaterNotices(), open: await ctx.readOpen() }).toStrictEqual({
    notices: [
      { shortID: asked.shortID, untilMs: 1_200_000, isBack: false },
      { shortID: asked.shortID, untilMs: 1_200_000, isBack: true },
    ],
    open: [
      {
        shortID: asked.shortID,
        expiry: { atMs: 1_260_000, source: 'policy' },
        laterUntilMs: 1_200_000,
      },
    ],
  });
});

test('it refuses a later past the question it puts off by more than 30 days', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  const answered = await ctx.answer({
    questionID: asked.questionID,
    choice: 'later',
    laterUntilMs: 1_000_000 + 31 * 24 * 60 * 60 * 1000,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'invalid-edit',
      issues: [
        {
          path: ['laterUntilMs'],
          message: 'the time to ask again must be at most 30 days ahead',
        },
      ],
    },
  });
});

test('it gives the asker the note of a rejection word for word', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'reject',
    note: 'Not carrots this year.',
  });

  await ctx.deliverDue();

  expect(ctx.readResultNotices()).toStrictEqual([
    {
      kind: 'rejected',
      actionID: asked.actionID,
      byActorID: 'owner',
      note: 'Not carrots this year.',
    },
  ]);
});

test('it refuses a note on an approval', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  const answered = await ctx.answer({
    questionID: asked.questionID,
    choice: 'approve',
    note: 'Go ahead.',
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'invalid-edit',
      issues: [{ path: ['note'], message: 'approve takes no note' }],
    },
  });
});

test('it erases the note of a put-off question when the action is forgotten', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant();

  await ctx.answer({
    questionID: asked.questionID,
    choice: 'later',
    laterUntilMs: 1_200_000,
    note: 'After the frost, please.',
  });

  await ctx.forgetAction(asked.actionID);

  const payloads = await ctx.readPutOffPayloads();

  expect(payloads).toStrictEqual([{ kind: 'erased', erasedAtMs: 1_000_000, why: 'forget' }]);
});
