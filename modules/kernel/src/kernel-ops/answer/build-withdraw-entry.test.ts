import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { buildSubjectsService } from '../../test-utils/build-subjects-service.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { KernelOperations, QuestionID, Ruling } from '../../types.ts';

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

  const testHost = await startTestHost({
    features: [garden],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'gardener', label: 'Gardener' },
    ],
    services: [buildSubjectsService('agent', ['thread'])],
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.operation === 'garden.plant' && input.check.kind === 'new'
          ? { kind: 'ask', reason: { text: 'ask before planting', credits: [] } }
          : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const inThread = (id: string) =>
    testHost.capability(undefined, { cause: [{ type: 'agent.thread', id }] });

  return {
    askToPlant: async (cause: readonly SubjectRef[]) => {
      const asked = await testHost
        .capability(undefined, { cause })
        .act('garden.plant', { seeds: 'carrots' });

      invariant(asked.kind === 'asked', 'the policy asks before planting');

      return asked;
    },
    askAsGardener: () =>
      testHost.host
        .capability({ id: 'gardener', label: 'Gardener' }, ['garden.plant'])
        .act('garden.plant', { seeds: 'turnips' }),
    listProposals: (filter: Parameters<KernelOperations['kernel.list-proposals']['apply']>[1]) =>
      inThread('greenhouse').act('kernel.list-proposals', filter),
    withdraw: (threadID: string, proposalID: string) =>
      inThread(threadID).act('kernel.withdraw', { proposalID }),
    withdrawAsGardener: (threadID: string, proposalID: string) =>
      testHost.host
        .capability({ id: 'gardener', label: 'Gardener' }, ['kernel.withdraw'], {
          cause: [{ type: 'agent.thread', id: threadID }],
        })
        .act('kernel.withdraw', { proposalID }),
    reject: (questionID: QuestionID) =>
      testHost.capability().act('kernel.answer', {
        questionID,
        choice: 'reject',
        seenDescriptionVersion: null,
      }),
    readStates: async () => {
      const listed = await testHost.capability().act('kernel.questions', {});

      invariant(listed.kind === 'done', 'the owner may list questions');

      return listed.value.map((question) => question.state);
    },
    deliverDue: () => testHost.runWorker('kernel.due'),
    readNotices: () => testHost.notices.map((notice) => notice.result.kind),
  };
}

test('it withdraws a question the same actor asked from another thread, and sends no notice back', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant([{ type: 'agent.thread', id: 'conversation' }]);
  const withdrawn = await ctx.withdraw('greenhouse', asked.shortID);

  await ctx.deliverDue();

  expect({
    withdrawn,
    states: await ctx.readStates(),
    notices: ctx.readNotices(),
  }).toStrictEqual({
    withdrawn: {
      kind: 'done',
      actionID: expect.any(String),
      value: { status: 'withdrawn' },
      sources: [],
      changed: expect.any(String),
    },
    states: [{ kind: 'withdrawn', by: { kind: 'asker' }, atMs: 0 }],
    notices: [],
  });
});

test('it answers closed for a question already answered', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant([{ type: 'agent.thread', id: 'conversation' }]);

  await ctx.reject(asked.questionID);

  const withdrawn = await ctx.withdraw('conversation', asked.shortID);

  expect(withdrawn).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { status: 'closed' },
    sources: [],
    changed: expect.any(String),
  });
});

test('it refuses a question another actor asked, even from the same thread', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPlant([{ type: 'agent.thread', id: 'conversation' }]);
  const withdrawn = await ctx.withdrawAsGardener('conversation', asked.shortID);

  expect(withdrawn).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'not-yours', message: 'You have no proposal with that ID.' },
    sentence: 'You have no proposal with that ID.',
  });
});

test('it lists other actors’ proposals and filters by actor and tool', async () => {
  const ctx = await setupTest();
  const own = await ctx.askToPlant([{ type: 'agent.thread', id: 'conversation' }]);
  const other = await ctx.askAsGardener();

  invariant(other.kind === 'asked', 'the gardener has a pending proposal');

  const result = await ctx.listProposals({});
  const mine = await ctx.listProposals({ by: 'me' });
  const others = await ctx.listProposals({ by: 'others', tool: 'garden_plant' });
  const missing = await ctx.listProposals({ tool: 'garden_water' });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      proposals: [
        { actorID: 'owner', shortID: own.shortID, sentence: 'Plant carrots.' },
        { actorID: 'gardener', shortID: other.shortID, sentence: 'Plant turnips.' },
      ],
    },
  });

  expect(mine).toMatchObject({
    kind: 'done',
    value: { proposals: [{ shortID: own.shortID }] },
  });

  expect(others).toMatchObject({
    kind: 'done',
    value: { proposals: [{ shortID: other.shortID, tool: 'garden_plant' }] },
  });

  expect(missing).toMatchObject({ kind: 'done', value: { proposals: [] } });
});

test('it refuses an ID no question has', async () => {
  const ctx = await setupTest();
  const withdrawn = await ctx.withdraw('conversation', 'qst_none');

  expect(withdrawn).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'not-yours', message: 'You have no proposal with that ID.' },
    sentence: 'You have no proposal with that ID.',
  });
});
