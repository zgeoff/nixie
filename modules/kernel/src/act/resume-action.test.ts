import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Answer, PolicyInput } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const stamp = kit.operation({
    description: 'Stamps a bed with the times of the call.',
    input: z.object({ name: z.string() }),
    output: z.object({ askedAtMs: z.number(), appliedAtMs: z.number(), startedSeq: z.number() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Stamp ${input.name}.`, fields: [] }),
    apply: (tx) =>
      Promise.resolve(
        done({
          askedAtMs: tx.action.askedAtMs,
          appliedAtMs: tx.action.appliedAtMs,
          startedSeq: tx.action.startedSeq,
        }),
      ),
  });

  const actedAs = z.object({ actorID: z.string(), cause: z.array(z.unknown()) });

  const copy = kit.operation({
    description: 'Copies a bed, recording who prepared and applied the copy.',
    input: z.object({ name: z.string() }),
    output: z.object({ prepared: actedAs, applied: actedAs }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Copy ${input.name}.`, fields: [] }),
    prepare: (_input, context) =>
      Promise.resolve({ actorID: context.action.actor.id, cause: [...context.action.cause] }),
    apply: (tx, _input, prepared) => {
      const applied = { actorID: tx.action.actor.id, cause: [...tx.action.cause] };

      return Promise.resolve(done({ prepared, applied }));
    },
  });

  const judged: PolicyInput[] = [];

  // With an event set, the sign's impact reads it and fails once an approval has drawn the card again.
  const flood: { eventID: string | null; isUp: boolean } = { eventID: null, isUp: false };

  const sign = kit.operation({
    description: 'Signs a bed with whose answer approved it.',
    input: z.object({ name: z.string() }),
    output: z.object({ approvedBy: z.unknown() }),
    impact: async (_input, tx) => {
      if (flood.eventID !== null && flood.isUp) {
        await tx.readPayload(flood.eventID);

        throw new Error('the bed flooded');
      }

      return { changesData: true, undoable: true, destinations: [], widensAccess: false };
    },
    describe: (input) => {
      flood.isUp = judged.some((ruled) => ruled.operation === 'kernel.answer');

      return { sentence: `Sign ${input.name}.`, fields: [] };
    },
    apply: (tx) =>
      Promise.resolve(done({ approvedBy: tx.action.approvedBy && [...tx.action.approvedBy] })),
  });

  const digs: string[] = [];

  // Each runs as the dig's description is drawn, as when a claim checks it is current.
  const drawings: (() => void)[] = [];

  const dig = kit.operation({
    description: 'Digs a bed once prepare has fetched the spade.',
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => {
      drawings.shift()?.();

      return { sentence: `Dig ${input.bed}.`, fields: [] };
    },
    prepare: (input) => {
      digs.push(input.bed);

      if (input.bed === 'rocky') {
        throw new Error('the spade hit rock');
      }

      return Promise.resolve();
    },
    apply: (_tx, input) => Promise.resolve(done({ bed: input.bed })),
  });

  // One per answer check, in order: an approval's first check comes before prepare, its second at
  // the commit look. during runs while the policy runs; afterRead runs once the kernel has read its
  // ruling, after the policy answered.
  const answerLooks: { readonly during: () => void; readonly afterRead: () => void }[] = [];
  const stops: Promise<unknown>[] = [];

  const garden = kit.feature({
    operations: {
      'garden.stamp': stamp,
      'garden.copy': copy,
      'garden.sign': sign,
      'garden.dig': dig,
    },
    projections: [
      kit.projection({
        name: 'waterings',
        version: 1,
        kinds: ['garden.watered'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [garden],
    startMs: 5000,
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
    policy: (_wired, input) => {
      judged.push(input);

      if (input.check.kind === 'answer') {
        const look = answerLooks.shift() ?? { during: () => {}, afterRead: () => {} };

        look.during();

        return Promise.resolve({
          get kind() {
            queueMicrotask(look.afterRead);

            return 'allow' as const;
          },
          reason: { text: 'answered', credits: [] },
        });
      }

      const isAsked =
        input.operation === 'garden.dig' ||
        z.object({ name: z.literal('north') }).safeParse(input.input).success;

      return Promise.resolve({
        kind: input.check.kind === 'new' && isAsked ? 'ask' : 'allow',
        reason: { text: 'ask before stamping', credits: [] },
      });
    },
  });

  const capability = testHost.capability();

  const stopHost = () => {
    stops.push(testHost.host.stop({ graceMs: 0 }));
  };

  return {
    ...testHost,
    judged,
    digs,
    flood,
    askToDig: (bed: string) => capability.act('garden.dig', { bed }),
    stopBeforeClaim: () => {
      answerLooks.push({ during: () => {}, afterRead: stopHost });
    },
    stopAfterClaimCheck: () => {
      answerLooks.push({
        during: () => {},
        afterRead: () => {
          drawings.push(stopHost);
        },
      });
    },
    waitForStops: () => Promise.all(stops),
    stopAtCommitLook: () => {
      answerLooks.push(
        { during: () => {}, afterRead: () => {} },
        { during: stopHost, afterRead: () => {} },
      );
    },
    restartHost: () => testHost.restart(),
    readOpenAnswer: async (on: typeof capability) => {
      const listed = await on.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one question waits, with a description');

      return {
        questionID: question.id,
        choice: 'approve' as const,
        seenDescriptionVersion: question.description.version,
      };
    },
    answer: (on: typeof capability, answer: Answer) => on.act('kernel.answer', answer),
    askToStamp: () => capability.act('garden.stamp', { name: 'north' }),
    askToCopyForJob: (jobID: string) =>
      testHost.host
        .capability({ id: 'assistant', label: 'Assistant' }, ['garden.copy'], {
          cause: [{ type: 'garden.bed', id: jobID }],
        })
        .act('garden.copy', { name: 'north' }),
    stampAtOnce: () => capability.act('garden.stamp', { name: 'south' }),
    waterBed: () =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.watered',
          subject: tx.newSubject('garden.bed'),

          payload: {},
        }),
      ),
    readOpenQuestion: async (actionID: string) => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      return listed.value.find((candidate) => candidate.actionID === actionID);
    },
    approveAction: async (actionID: string) => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const question = listed.value.find((candidate) => candidate.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the action waits, with a description');

      return capability.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    approveOpen: async () => {
      const listed = await capability.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one question waits, with a description');

      return capability.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
  };
}

test('it applies an answered action with the time of its original call as askedAtMs', async () => {
  const ctx = await setupTest();

  await ctx.askToStamp();

  ctx.clock.advance(3000);

  const answered = await ctx.approveOpen();

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: expect.any(String),
        value: { askedAtMs: 5000, appliedAtMs: 8000, startedSeq: expect.any(Number) },
        sources: [],
      },
    },
    sources: [
      { type: 'kernel.question', id: expect.any(String) },
      { type: 'kernel.action', id: expect.any(String) },
    ],
  });
});

test('it applies an answered action with the seq of its own start, before a change made in the same millisecond', async () => {
  const ctx = await setupTest();
  const headSeq = await ctx.host.readHeadSeq();

  await ctx.askToStamp();

  const watered = await ctx.waterBed();
  const answered = await ctx.approveOpen();

  expect({ answered, isWateredLater: watered.seq > headSeq + 1 }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'done',
          actionID: expect.any(String),
          value: { askedAtMs: 5000, appliedAtMs: 5000, startedSeq: headSeq + 1 },
          sources: [],
        },
      },
      sources: [
        { type: 'kernel.question', id: expect.any(String) },
        { type: 'kernel.action', id: expect.any(String) },
      ],
    },
    isWateredLater: true,
  });
});

test('it tells an approved action the cause of the answer', async () => {
  const ctx = await setupTest();

  const gate = ctx.capability(undefined, { cause: [{ type: 'garden.bed', id: 'gate' }] });

  await gate.act('garden.sign', { name: 'north' });

  const session = { type: 'garden.bed', id: 'your-session' };

  const answer = await ctx.readOpenAnswer(gate);
  const answered = await ctx.answer(ctx.capability(undefined, { cause: [session] }), answer);

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: expect.any(String),
        value: { approvedBy: [session] },
        sources: [],
      },
    },
    sources: [
      { type: 'kernel.question', id: expect.any(String) },
      { type: 'kernel.action', id: expect.any(String) },
    ],
  });
});

test('it tells an action allowed at once that nobody approved it', async () => {
  const ctx = await setupTest();

  const gate = ctx.capability(undefined, { cause: [{ type: 'garden.bed', id: 'gate' }] });

  await gate.act('garden.sign', { name: 'north' });

  const signed = await gate.act('garden.sign', { name: 'south' });

  expect(signed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { approvedBy: null },
    sources: [],
    changed: 'south',
  });
});

test('it applies an action allowed at once with the seq of its own start', async () => {
  const ctx = await setupTest();
  const headSeq = await ctx.host.readHeadSeq();
  const stamped = await ctx.stampAtOnce();

  expect(stamped).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { askedAtMs: 5000, appliedAtMs: 5000, startedSeq: headSeq + 1 },
    sources: [],
    changed: 'south',
  });
});

test('it judges, prepares and applies an answered action as the actor and cause that asked, not the answerer', async () => {
  const ctx = await setupTest();

  await ctx.askToCopyForJob('job-plum');

  const asked = await ctx.askToCopyForJob('job-seed-swap');

  invariant(asked.kind === 'asked', 'the policy asks before each copy');

  const held = await ctx.readOpenQuestion(asked.actionID);

  ctx.judged.length = 0;

  const answered = await ctx.approveAction(asked.actionID);

  const judged = ctx.judged
    .filter((input) => input.operation !== 'kernel.questions')
    .map((input) => ({
      operation: input.operation,
      check: input.check.kind,
      actorID: input.actor.id,
      cause: input.cause,
    }));

  const job = { actorID: 'assistant', cause: [{ type: 'garden.bed', id: 'job-seed-swap' }] };
  const answer = { operation: 'kernel.answer', check: 'new' as const, actorID: 'owner', cause: [] };

  expect({
    heldFor: { actorID: held?.actorID, cause: held?.cause },
    answered,
    judged,
  }).toStrictEqual({
    heldFor: job,
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'done',
          actionID: asked.actionID,
          value: { prepared: job, applied: job },
          sources: [],
        },
      },
      sources: [
        { type: 'kernel.question', id: expect.any(String) },
        { type: 'kernel.action', id: asked.actionID },
      ],
    },
    judged: [
      answer,
      answer,
      { operation: 'garden.copy', check: 'answer', ...job },
      { operation: 'garden.copy', check: 'answer', ...job },
    ],
  });
});

test('it judges, prepares and applies an action answered after a restart as the actor and cause that asked', async () => {
  const ctx = await setupTest();

  await ctx.askToCopyForJob('job-plum');

  const asked = await ctx.askToCopyForJob('job-seed-swap');

  invariant(asked.kind === 'asked', 'the policy asks before each copy');

  const restarted = await ctx.restart();

  const owner = restarted.capability();

  const listed = await owner.act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', 'the questions read after the restart');

  const held = listed.value.find((question) => question.actionID === asked.actionID);

  invariant(held?.description.kind === 'drawn', 'the action still waits after the restart');

  ctx.judged.length = 0;

  const answered = await owner.act('kernel.answer', {
    questionID: held.id,
    choice: 'approve',
    seenDescriptionVersion: held.description.version,
  });

  const judged = ctx.judged
    .filter((input) => input.operation === 'garden.copy')
    .map((input) => ({ check: input.check.kind, actorID: input.actor.id, cause: input.cause }));

  const job = { actorID: 'assistant', cause: [{ type: 'garden.bed', id: 'job-seed-swap' }] };

  expect({ heldFor: { actorID: held.actorID, cause: held.cause }, answered, judged }).toStrictEqual(
    {
      heldFor: job,
      answered: {
        kind: 'done',
        actionID: expect.any(String),
        value: {
          kind: 'answered',
          result: {
            kind: 'done',
            actionID: asked.actionID,
            value: { prepared: job, applied: job },
            sources: [],
          },
        },
        sources: [
          { type: 'kernel.question', id: held.id },
          { type: 'kernel.action', id: asked.actionID },
        ],
      },
      judged: [
        { check: 'answer', ...job },
        { check: 'answer', ...job },
      ],
    },
  );
});

test('#resume keeps the question open when the host stops before an approval claims it, and a later approval prepares it once', async () => {
  const ctx = await setupTest();

  await ctx.askToDig('east');

  const answer = await ctx.readOpenAnswer(ctx.capability());

  ctx.stopBeforeClaim();

  await ctx.answer(ctx.capability(), answer);

  const restarted = await ctx.restartHost();
  const reopened = await ctx.readOpenAnswer(restarted.capability());
  const again = await ctx.answer(restarted.capability(), reopened);

  expect({ again, digs: ctx.digs }).toStrictEqual({
    again: expect.objectContaining({
      kind: 'done',
      value: {
        kind: 'answered',
        result: {
          kind: 'done',
          actionID: expect.any(String),
          value: { bed: 'east' },
          sources: [],
        },
      },
    }),
    digs: ['east'],
  });
});

test('#resume prepares nothing, and answers stopped as begun, when the host stops between an approval claim and its prepare', async () => {
  const ctx = await setupTest();

  await ctx.askToDig('west');

  const answer = await ctx.readOpenAnswer(ctx.capability());

  ctx.stopAfterClaimCheck();

  const answered = await ctx.answer(ctx.capability(), answer);

  await ctx.waitForStops();

  expect({ answered, digs: ctx.digs }).toStrictEqual({
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'not-run', result: { kind: 'stopped', hasBegun: true } },
      sources: [
        { type: 'kernel.question', id: answer.questionID },
        { type: 'kernel.action', id: expect.any(String) },
      ],
    },
    digs: [],
  });
});

test('#resume prepares an approved operation once for two concurrent approvals', async () => {
  const ctx = await setupTest();

  await ctx.askToDig('west');

  const answer = await ctx.readOpenAnswer(ctx.capability());

  const results = await Promise.all([
    ctx.answer(ctx.capability(), answer),
    ctx.answer(ctx.capability(), answer),
  ]);

  const kinds = results.map((result) => (result.kind === 'done' ? result.value.kind : result.kind));

  expect({ kinds: kinds.toSorted(), digs: ctx.digs }).toStrictEqual({
    kinds: ['answered', 'closed'],
    digs: ['west'],
  });
});

test('#resume settles an approval whose prepare failed as failed, so a second approval prepares nothing', async () => {
  const ctx = await setupTest();

  await ctx.askToDig('rocky');

  const answer = await ctx.readOpenAnswer(ctx.capability());
  const first = await ctx.answer(ctx.capability(), answer);
  const second = await ctx.answer(ctx.capability(), answer);

  expect({
    first,
    second: second.kind === 'done' ? second.value.kind : second.kind,
    digs: ctx.digs,
  }).toStrictEqual({
    first: expect.objectContaining({
      kind: 'done',
      value: {
        kind: 'answered',
        result: {
          kind: 'failed',
          actionID: expect.any(String),
          reason: expect.stringContaining('the spade hit rock'),
        },
      },
    }),
    second: 'closed',
    digs: ['rocky'],
  });
});

test('#resume shows in activity what the impact of an approval read before it failed, and keeps the question open', async () => {
  const ctx = await setupTest();
  const bed = await ctx.waterBed();
  const asked = await ctx.capability().act('garden.sign', { name: 'north' });

  invariant(asked.kind === 'asked', 'the policy asks before signing');

  ctx.flood.eventID = bed.eventID;

  const answered = await ctx.approveOpen();
  const activity = await ctx.capability().act('kernel.activity', { about: bed.subject });

  ctx.flood.eventID = null;

  const open = await ctx.readOpenQuestion(asked.actionID);

  invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  expect({
    answer: answered.value,
    records: activity.value.records.map((record) => [record.operation, record.sources]),
    open: open?.state.kind,
  }).toStrictEqual({
    answer: {
      kind: 'not-run',
      result: {
        kind: 'failed',
        actionID: asked.actionID,
        reason: expect.stringContaining('the bed flooded'),
      },
    },
    records: [
      [
        'kernel.answer',
        [
          { type: 'kernel.question', id: asked.questionID },
          { type: 'kernel.action', id: asked.actionID },
          { type: 'garden.bed', id: bed.subject.id },
        ],
      ],
    ],
    open: 'open',
  });
});

test('#resume keeps the question open when the host stops at the commit look of an approved operation with no prepare', async () => {
  const ctx = await setupTest();

  await ctx.askToStamp();

  const answer = await ctx.readOpenAnswer(ctx.capability());

  ctx.stopAtCommitLook();

  await ctx.answer(ctx.capability(), answer);

  const restarted = await ctx.restartHost();
  const reopened = await ctx.readOpenAnswer(restarted.capability());
  const again = await ctx.answer(restarted.capability(), reopened);

  expect(again).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });
});
