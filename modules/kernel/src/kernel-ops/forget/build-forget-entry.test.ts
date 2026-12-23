import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling } from '../../types.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';

async function setupTest() {
  const garden = buildTestGarden({ label: 'a bed' });
  const judged: PolicyInput[] = [];
  const rulings: { forget: Ruling['kind'] } = { forget: 'allow' };

  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const forgetKind = input.check.kind === 'new' ? rulings.forget : 'allow';
    const kind = input.operation === 'kernel.forget' ? forgetKind : 'allow';

    return Promise.resolve({ kind, reason: { text: `ruled on ${input.operation}`, credits: [] } });
  };

  const host = await startTestHost({ features: [garden], policy, startMs: 3_000_000 });

  const capability = host.capability();

  return {
    judged,
    rulings,
    capability,
    plant: async (name: string) => {
      const planted = await capability.act('garden.plant', { name });

      invariant(planted.kind === 'done', `the policy allows planting, got ${planted.kind}`);

      return planted;
    },
    readBeds: () =>
      host.read(garden, (tx) => tx.db.selectFrom('garden_beds').select(['name']).execute()),
  };
}

test('#kernel.forget erases a subject and the results drawn from it', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  const forgotten = await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 1, erasedResults: 1, withdrawnQuestions: 0, abandonedSends: 0 },
    sources: [],
  });
});

test('#kernel.forget removes the subject from its feature tables', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  await ctx.plant('roses');

  await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  const beds = await ctx.readBeds();

  expect(beds).toStrictEqual([{ name: 'roses' }]);
});

test('#kernel.forget tells the policy it changes data and has no undo', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  const impacts = ctx.judged
    .filter((input) => input.operation === 'kernel.forget')
    .map((input) => input.impact);

  expect(impacts).toStrictEqual([
    { changesData: true, undoable: false, destinations: [], contacts: [], widensAccess: false },
    { changesData: true, undoable: false, destinations: [], contacts: [], widensAccess: false },
  ]);
});

test('#kernel.forget erases nothing for a subject nixie never held', async () => {
  const ctx = await setupTest();

  const forgotten = await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: 'no-such-bed' },
  });

  const value = forgotten.kind === 'done' ? forgotten.value : null;

  expect(value).toStrictEqual({
    erasedEvents: 0,
    erasedResults: 0,
    withdrawnQuestions: 0,
    abandonedSends: 0,
  });
});

test('#kernel.forget runs once the user approves a forget the policy asked about', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  ctx.rulings.forget = 'ask';

  const asked = await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  invariant(asked.kind === 'asked', `the policy asks before a forget, got ${asked.kind}`);

  const questions = await ctx.capability.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const question = questions.value.find((candidate) => candidate.id === asked.questionID);

  invariant(question?.description.kind === 'drawn', 'the question has a description');

  const answered = await ctx.capability.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const value = answered.kind === 'done' ? answered.value : null;

  expect(value).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: asked.actionID,
      value: { erasedEvents: 1, erasedResults: 1, withdrawnQuestions: 0, abandonedSends: 0 },
      sources: [],
    },
  });
});
