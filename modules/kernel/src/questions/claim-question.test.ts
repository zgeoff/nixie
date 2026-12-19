import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildTestTower } from '../sends/test-utils/build-test-tower.ts';
import type { Belfry } from '../sends/test-utils/build-test-tower.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({
    features: [buildTestTower(belfry)],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'bell.ring' && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ask before ringing', credits: [] },
      }),
  });

  const you = testHost.capability();

  const readOpenQuestion = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'the questions read');

    const [question] = listed.value;

    invariant(question !== undefined, 'one question is open');

    return question;
  };

  return {
    ...testHost,
    belfry,
    you,
    readOpenQuestion,
    askToRing: async (tune: string) => {
      const asked = await you.actUnchecked('bell.ring', { tune });

      invariant(asked.kind === 'asked', `the ring ended ${asked.kind}`);

      return readOpenQuestion();
    },
  };
}

test('it answers stale to an approval of an operation that changed since the card was shown, and shows the new card', async () => {
  const ctx = await setupTest();
  const shown = await ctx.askToRing('evensong');

  invariant(shown.description.kind === 'drawn', 'the card was drawn');

  ctx.belfry.basis = 'v2';

  const answered = await ctx.you.act('kernel.answer', {
    questionID: shown.id,
    choice: 'approve',
    seenDescriptionVersion: shown.description.version,
  });

  const current = await ctx.readOpenQuestion();

  expect({
    answered: answered.kind === 'done' ? answered.value.kind : answered.kind,
    hasNewVersion:
      current.description.kind === 'drawn' &&
      current.description.version !== shown.description.version,
  }).toStrictEqual({ answered: 'stale', hasNewVersion: true });
});

test('it keeps the sentence and plain lines of a question whose operation went, and offers only Reject', async () => {
  const ctx = await setupTest();

  await ctx.askToRing('evensong');

  ctx.belfry.isBellUp = false;

  const question = await ctx.readOpenQuestion();

  expect({
    description: question.description,
    choices: question.choices.map((choice) => choice.label),
  }).toStrictEqual({
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Ring the evensong tune.',
        fields: [{ label: 'Tune', value: 'evensong' }],
      },
      version: expect.stringMatching(/^kept\//u),
    },
    choices: ['Reject'],
  });
});
