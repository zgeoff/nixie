import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { buildTestPump } from '../holds/test-utils/build-test-pump.ts';
import type { PumpOutside } from '../holds/test-utils/build-test-pump.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { Ruling } from '../types.ts';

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
  const pump = buildTestPump(outside);

  // Asks before each sowing, and before each attempt to water.
  const testHost = await startTestHost({
    features: [pump],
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

  const inJob = (jobID: string) =>
    testHost.capability(['pump.sow', 'pump.water'], { cause: [{ type: 'pump.job', id: jobID }] });

  const readQuestions = async () => {
    const listed = await you.act('kernel.questions', {});

    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    return listed.value;
  };

  return {
    ...testHost,
    outside,
    rule,
    askToSow: async (jobID: string, bed: string) => {
      const asked = await inJob(jobID).act('pump.sow', { bed });

      invariant(asked.kind === 'asked', `the sowing ended ${asked.kind}`);

      return asked;
    },

    // Starts a watering whose first attempt waits on you, before anything goes out.
    askToWater: async (jobID: string, bed: string) => {
      const sending = await inJob(jobID).act('pump.water', { bed });

      invariant(sending.kind === 'sending', `the watering ended ${sending.kind}`);

      await waitForQuiet();

      return sending;
    },
    stopJob: (jobID: string) =>
      testHost.write(pump, (tx) => tx.stopCause({ type: 'pump.job', id: jobID })),
    forgetAction: (actionID: string) =>
      you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    approve: async (questionID: string) => {
      const questions = await readQuestions();

      const question = questions.find((candidate) => candidate.id === questionID);

      invariant(question !== undefined, 'the question is listed');

      const answered = await you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: null,
      });

      return answered.kind === 'done' ? answered.value : answered.kind;
    },
    readStates: async () => {
      const questions = await readQuestions();

      return questions.map((question) => question.state);
    },

    // The store refuses each new notice until it is let write them again.
    refuseNotices: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`CREATE TRIGGER refuse_notices BEFORE INSERT ON kernel_notices BEGIN SELECT RAISE(ABORT, 'the disk is full'); END`.execute(
          KERNEL_OWNER.toTables(tx),
        );
      }),
    takeNotices: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`DROP TRIGGER refuse_notices`.execute(KERNEL_OWNER.toTables(tx));
      }),

    // The store refuses to close the one question.
    refuseClose: (questionID: string) =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`CREATE TRIGGER refuse_close BEFORE UPDATE ON kernel_questions WHEN OLD.question_id = ${sql.lit(questionID)} BEGIN SELECT RAISE(ABORT, 'the page is damaged'); END`.execute(
          KERNEL_OWNER.toTables(tx),
        );
      }),
  };
}

test('it expires the other due questions when one fails to close, then reports the failure', async () => {
  const ctx = await setupTest();

  ctx.outside.expiresAtMs = 1_999_000;

  const broken = await ctx.askToSow('job-1', 'north');

  ctx.outside.expiresAtMs = 2_000_000;

  await ctx.askToSow('job-1', 'east');
  await ctx.refuseClose(broken.questionID);

  ctx.clock.advance(1_000_000);

  const [expiring] = await Promise.allSettled([ctx.runWorker('kernel.due')]);
  const states = await ctx.readStates();

  expect({ expiring: expiring.status, states }).toStrictEqual({
    expiring: 'rejected',
    states: [{ kind: 'open' }, { kind: 'expired', source: 'operation', atMs: 2_000_000 }],
  });
});

test('it leaves one expiry and one notice after an expiry whose transaction never committed', async () => {
  const ctx = await setupTest();

  ctx.outside.expiresAtMs = 2_000_000;

  const asked = await ctx.askToSow('job-1', 'north');

  ctx.clock.advance(1_000_000);

  await ctx.refuseNotices();
  await Promise.allSettled([ctx.runWorker('kernel.due')]);

  const failed = await ctx.readStates();

  await ctx.takeNotices();
  await ctx.runWorker('kernel.due');
  await ctx.runWorker('kernel.due');

  const expiries = await ctx.readKindPayloads('kernel.question-expired');

  expect({ failed, expiries: expiries.length, notices: ctx.notices }).toMatchObject({
    failed: [{ kind: 'open' }],
    expiries: 1,
    notices: [{ actionID: asked.actionID, result: { kind: 'expired', actionID: asked.actionID } }],
  });
});

test('it answers closed with the withdrawal to an approval after a stop', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToSow('job-1', 'north');

  await ctx.stopJob('job-1');

  const answered = await ctx.approve(asked.questionID);

  const by = { kind: 'stop' as const, cause: { type: 'pump.job' as const, id: 'job-1' } };

  expect({ answered, sown: ctx.outside.sown }).toStrictEqual({
    answered: {
      kind: 'closed',
      state: { kind: 'withdrawn', by, atMs: 1_000_000 },
      result: { kind: 'withdrawn', actionID: asked.actionID, by },
    },
    sown: [],
  });
});

test('it finds nothing to approve once the held action is forgotten', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToSow('job-1', 'north');

  await ctx.forgetAction(asked.actionID);

  const answered = await ctx.approve(asked.questionID);

  const by = {
    kind: 'forget' as const,
    subject: { type: 'kernel.action' as const, id: asked.actionID },
  };

  expect({ answered, sown: ctx.outside.sown }).toMatchObject({
    answered: { kind: 'closed', state: { kind: 'withdrawn', by, atMs: 1_000_000 } },
    sown: [],
  });
});

test('it calls a send off, and sends nothing, when the question its attempt waits on expires', async () => {
  const ctx = await setupTest();

  ctx.rule.expiresAtMs = 2_000_000;

  const sending = await ctx.askToWater('job-1', 'north');

  ctx.clock.advance(1_000_000);

  await ctx.runWorker('kernel.due');

  const states = await ctx.readStates();

  expect({ states, watered: ctx.outside.watered, notices: ctx.notices }).toMatchObject({
    states: [{ kind: 'expired', source: 'policy', atMs: 2_000_000 }],
    watered: [],
    notices: [
      {
        actionID: sending.actionID,
        result: { kind: 'sent', outcome: { kind: 'abandoned', by: 'ruling' } },
      },
    ],
  });
});

test('it calls a send off as a stop, and sends nothing, when its task stops while an attempt waits on you', async () => {
  const ctx = await setupTest();
  const sending = await ctx.askToWater('job-1', 'north');

  await ctx.stopJob('job-1');
  await ctx.runWorker('kernel.due');

  const states = await ctx.readStates();

  expect({ states, watered: ctx.outside.watered, notices: ctx.notices }).toMatchObject({
    states: [{ kind: 'withdrawn', by: { kind: 'stop', cause: { id: 'job-1' } } }],
    watered: [],
    notices: [
      {
        actionID: sending.actionID,
        result: { kind: 'sent', outcome: { kind: 'abandoned', by: 'stop' } },
      },
    ],
  });
});
