import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildTestPump } from '../holds/test-utils/build-test-pump.ts';
import type { PumpOutside } from '../holds/test-utils/build-test-pump.ts';
import { readTestKernel } from '../test-utils/read-test-kernel.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionID, QuestionsFilter, Ruling } from '../types.ts';
import { readClosed } from './read-closed.ts';

async function setupTest() {
  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const rule: { expiresAtMs: number | null } = { expiresAtMs: null };

  // Asks before each sowing, and before each attempt to water.
  const testHost = await startTestHost({
    features: [buildTestPump(outside)],
    startMs: 1_000_000,
    policy: (_wired, input) => {
      const isAsked =
        (input.operation === 'pump.sow' && input.check.kind === 'new') ||
        (input.operation === 'pump.water' && input.check.kind === 'attempt');

      const ruling: Ruling = isAsked
        ? {
            kind: 'ask',
            reason: { text: 'ask before tending', credits: [] },
            ...(rule.expiresAtMs === null ? {} : { expiresAtMs: rule.expiresAtMs }),
          }
        : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const you = testHost.capability();

  const readQuestions = async (filter: QuestionsFilter = {}) => {
    const listed = await you.act('kernel.questions', filter);

    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    return listed.value;
  };

  return {
    ...testHost,
    outside,
    rule,
    you,
    readQuestions,
    readClosed: (actionID: ActionID) =>
      readTestKernel(testHost, (context, ktx) => readClosed(ktx, context, actionID)),
    inJob: (jobID: string) =>
      testHost.capability(['pump.sow', 'pump.water'], {
        cause: [{ type: 'pump.job', id: jobID }],
      }),
  };
}

test('#raise records an open question with its description, choices and the earlier expiry', async () => {
  const ctx = await setupTest();

  ctx.outside.expiresAtMs = 5_000_000;
  ctx.rule.expiresAtMs = 2_000_000;

  const asked = await ctx.inJob('job-1').act('pump.sow', { bed: 'north' });

  invariant(asked.kind === 'asked', `the sowing ended ${asked.kind}`);

  const questions = await ctx.readQuestions();

  expect(questions).toStrictEqual([
    {
      id: asked.questionID,
      shortID: expect.stringMatching(/^qst_/u),
      actionID: asked.actionID,
      operation: 'pump.sow',
      actorID: 'owner',
      cause: [{ type: 'pump.job', id: 'job-1' }],
      reason: { kind: 'ruling', reason: { text: 'ask before tending', credits: [] }, sendID: null },
      choices: [
        { choice: 'approve', label: 'Approve' },
        { choice: 'reject', label: 'Reject' },
        { choice: 'later', label: 'Ask me later' },
      ],
      description: {
        kind: 'drawn',
        value: { sentence: 'Tend north', fields: [] },
        version: expect.any(String),
      },
      raisedAtMs: 1_000_000,
      askedAtMs: 1_000_000,
      expiry: { atMs: 2_000_000, source: 'policy' },
      laterUntilMs: null,
      state: { kind: 'open' },
    },
  ]);
});

test('#answer rejects a held action without running it, settles it as rejected and queues one late notice', async () => {
  const ctx = await setupTest();
  const asked = await ctx.inJob('job-1').act('pump.sow', { bed: 'north' });

  invariant(asked.kind === 'asked', `the sowing ended ${asked.kind}`);

  const answered = await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  await ctx.runWorker('kernel.due');

  const result = { kind: 'rejected' as const, actionID: asked.actionID, byActorID: 'owner' };

  expect({ answered, sown: ctx.outside.sown, notices: ctx.notices }).toMatchObject({
    answered: { value: { kind: 'answered', result } },
    sown: [],
    notices: [{ actionID: asked.actionID, result }],
  });
});

test('#answer refuses an approval of a send whose description fails to draw, keeps the question open and sends nothing', async () => {
  const ctx = await setupTest();

  await ctx.you.act('pump.water', { bed: 'north' });

  await waitForQuiet();

  const [question] = await ctx.readQuestions({ state: 'open' });

  invariant(question !== undefined, 'the attempt asked');

  Object.defineProperty(ctx.outside, 'sentence', {
    get: () => {
      throw new Error('the garden map is unreadable');
    },
  });

  const answered = await ctx.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  await waitForQuiet();

  const open = await ctx.readQuestions({ state: 'open' });

  expect({
    answered: answered.kind === 'done' ? answered.value : answered.kind,
    watered: ctx.outside.watered,
    open: open.map((still) => still.id),
  }).toStrictEqual({
    answered: {
      kind: 'invalid-edit',
      issues: [
        {
          path: ['choice'],
          message: 'the action can no longer be described, so it can only be rejected or dropped',
        },
      ],
    },
    watered: [],
    open: [question.id],
  });
});

test('#read lists the open questions of one cause only', async () => {
  const ctx = await setupTest();
  const kept = await ctx.inJob('job-1').act('pump.sow', { bed: 'north' });

  await ctx.inJob('job-2').act('pump.sow', { bed: 'east' });

  const closed = await ctx.inJob('job-1').act('pump.sow', { bed: 'south' });

  invariant(kept.kind === 'asked' && closed.kind === 'asked', 'each sowing asks');

  await ctx.you.act('kernel.answer', {
    questionID: closed.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const questions = await ctx.readQuestions({
    cause: { type: 'pump.job', id: 'job-1' },
    state: 'open',
  });

  expect(questions.map((question) => question.id)).toStrictEqual([kept.questionID]);
});

test('#readClosed names the question that the user approved, and when', async () => {
  const ctx = await setupTest();
  const asked = await ctx.inJob('job-1').act('pump.sow', { bed: 'north' });

  invariant(asked.kind === 'asked', `the sowing ended ${asked.kind}`);

  const open = await ctx.readClosed(asked.actionID);
  const [question] = await ctx.readQuestions({ state: 'open' });

  invariant(question?.description.kind === 'drawn', 'the sowing has a described question');

  ctx.clock.advance(60_000);

  await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const closed = await ctx.readClosed(asked.actionID);

  expect({ open, closed }).toStrictEqual({
    open: null,
    closed: { shortID: asked.shortID, approvedAtMs: 1_060_000 },
  });
});
