import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { SubjectRef } from '../../core-tier/types.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { Feature, PolicyInput, Ruling } from '../../types.ts';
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

  // The host that runs now, which a restart replaces.
  const running: { host: Pick<typeof host, 'capability' | 'restart'> } = { host };

  const restart = async (features: readonly Feature[]) => {
    running.host = await running.host.restart(features);

    return running.host.capability();
  };

  return {
    judged,
    rulings,
    capability,
    actFor: (cause: readonly SubjectRef[]) => host.capability(['garden.plant'], { cause }),
    restartWithEndedBeds: () => restart([buildTestGarden({ label: 'a bed', isBedEnded: true })]),
    restartWithNoGarden: () => restart([]),
    restartWithWideningForgets: () =>
      restart([buildTestGarden({ label: 'a bed', forgetWidens: true })]),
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
    changed: expect.any(String),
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

test('#kernel.forget tells the policy that it widens access when the feature of the subject says so', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');
  const capability = await ctx.restartWithWideningForgets();

  await capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  await capability.act('kernel.forget', {
    subject: { type: 'kernel.action', id: planted.actionID },
  });

  const widens = ctx.judged
    .filter((input) => input.operation === 'kernel.forget')
    .map((input) => input.impact.widensAccess);

  expect(widens).toStrictEqual([true, true, false, false]);
});

test('#kernel.forget erases nothing more the second time', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  const subject = { type: 'garden.bed', id: planted.value.bedID };

  await ctx.capability.act('kernel.forget', { subject });

  const again = await ctx.capability.act('kernel.forget', { subject });

  expect(again).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 0, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    sources: [],
    changed: expect.any(String),
  });
});

test.each([
  {
    named: 'a subject nixie never held',
    subject: { type: 'garden.bed', id: 'no-such-bed' },
    refusal: { code: 'unknown-subject' },
    message: "nixie knows no garden.bed no-such-bed, so it can't forget it.",
  },
  {
    named: "a record of nixie's own that is no action",
    subject: { type: 'kernel.question', id: 'q-1' },
    refusal: { code: 'kept-by-nixie' },
    message:
      "nixie can't forget kernel.question q-1, because it is one of nixie's own records. Forget the action it belongs to.",
  },
])('#kernel.forget refuses $named before the user is asked, and says why', async (row) => {
  const ctx = await setupTest();

  ctx.rulings.forget = 'ask';

  const refused = await ctx.capability.act('kernel.forget', { subject: row.subject });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { ...row.refusal, subject: row.subject },
    sentence: row.message,
  });
});

test('#kernel.forget takes a subject that only the cause of an action names', async () => {
  const ctx = await setupTest();

  const planted = await ctx
    .actFor([{ type: 'garden.bed', id: 'visitors' }])
    .act('garden.plant', { name: 'herbs' });

  const forgotten = await ctx.capability.act('kernel.forget', {
    subject: { type: 'garden.bed', id: 'visitors' },
  });

  expect({ planted: planted.kind, forgotten: forgotten.kind }).toStrictEqual({
    planted: 'done',
    forgotten: 'done',
  });
});

test('it refuses a subject that must be ended, also while its feature is left out', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  const subject = { type: 'garden.bed', id: planted.value.bedID };

  await ctx.restartWithEndedBeds();

  const without = await ctx.restartWithNoGarden();
  const refused = await without.act('kernel.forget', { subject });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', subject, endedBy: 'garden' },
  });
});

test('it forgets a subject again once its feature no longer says that it must be ended', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  await ctx.restartWithEndedBeds();

  const next = await ctx.restartWithWideningForgets();

  const forgotten = await next.act('kernel.forget', {
    subject: { type: 'garden.bed', id: planted.value.bedID },
  });

  expect(forgotten.kind).toBe('done');
});

test('it refuses at run time what became unremovable after the ask, with the same sentence', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('herbs');

  const subject = { type: 'garden.bed', id: planted.value.bedID };

  ctx.rulings.forget = 'ask';

  const asked = await ctx.capability.act('kernel.forget', { subject });

  invariant(asked.kind === 'asked', `the policy asks before a forget, got ${asked.kind}`);

  // The next release declares that a bed must be ended.
  const next = await ctx.restartWithEndedBeds();
  const early = await next.act('kernel.forget', { subject });
  const questions = await next.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const question = questions.value.find((open) => open.id === asked.questionID);

  invariant(question?.description.kind === 'drawn', 'the question has a description');

  const answered = await next.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const sentence = `nixie can't forget garden.bed ${subject.id}, because it must be ended. The garden feature ends it.`;
  const atRun = answered.kind === 'done' ? answered.value : null;

  const refused = {
    kind: 'refused' as const,
    actionID: expect.any(String),
    sentence,
    refusal: { code: 'never-forgotten' as const, subject, endedBy: 'garden' },
  };

  expect({ early, atRun }).toStrictEqual({
    early: refused,
    atRun: { kind: 'answered', result: refused },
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
