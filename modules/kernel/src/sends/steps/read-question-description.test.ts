import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { waitForAbort } from '../../act/test-utils/wait-for-abort.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import { buildTestTower } from '../test-utils/build-test-tower.ts';
import type { Belfry } from '../test-utils/build-test-tower.ts';

async function setupTest() {
  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({ features: [buildTestTower(belfry)] });

  return {
    ...testHost,
    belfry,
    ring: (tune: string) => testHost.capability().actByName('bell.ring', { tune }),
    readQuestionsAfterRestart: async () => {
      const restarted = await testHost.restart();

      await waitForQuiet();

      const listed = await restarted.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      return listed.value;
    },
  };
}

test('it asks about a send a restart cut, once its operation has gone, with the words it kept and no offer to send it again', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();

  ctx.belfry.ring = (_tune, signal) => {
    started.resolve(undefined);

    return waitForAbort(signal);
  };

  await ctx.ring('evensong');

  await started.promise;

  ctx.belfry.isBellUp = false;

  const questions = await ctx.readQuestionsAfterRestart();

  expect(
    questions.map((question) => ({
      reason: question.reason.kind,
      description: question.description,
      choices: question.choices.map((choice) => choice.label),
    })),
  ).toStrictEqual([
    {
      reason: 'unknown-send',
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Ring the evensong tune.',
          fields: [{ label: 'Tune', value: 'evensong' }],
        },
        version: expect.stringMatching(/^kept\//u),
      },
      choices: ['It happened', 'Drop it'],
    },
  ]);
});
