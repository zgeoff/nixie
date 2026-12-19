import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestTower } from '../test-utils/build-test-tower.ts';
import type { Belfry } from '../test-utils/build-test-tower.ts';

async function setupTest() {
  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({ features: [buildTestTower(belfry)] });

  const readSend = () =>
    testHost.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
    belfry,
    readSend,
    ring: async (tune: string) => {
      const sending = await testHost.capability().actUnchecked('bell.ring', { tune });

      invariant(sending.kind === 'sending', `the ring ended ${sending.kind}`);

      return sending.actionID;
    },
    waitForRetry: () =>
      waitFor(async () => {
        const send = await readSend();

        expect(send).toMatchObject({ state: 'queued', attempts: 1 });
      }),
    readQuestions: async () => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      return listed.value;
    },
  };
}

test('it ends a waiting send whose operation has gone as failed, saying nothing was sent', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () =>
    Promise.reject(new SendRefusedError('the bell is busy', { canClear: true }));

  const actionID = await ctx.ring('evensong');

  await ctx.waitForRetry();

  ctx.belfry.isBellUp = false;

  ctx.clock.advance(3_600_000);

  await ctx.runWorker('kernel.due');

  const payloads = await ctx.readActionPayloads(actionID);

  expect(payloads.settled).toMatchObject({
    kind: 'present',
    payload: {
      result: {
        kind: 'sent',
        outcome: { kind: 'failed', reason: 'bell.ring has gone, so nothing was sent' },
      },
    },
  });
});

test('it asks the user, and offers no send again, when a send that may have gone out waits and its operation has gone', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () => Promise.reject(new Error('the rope snapped'));

  await ctx.ring('evensong');
  await ctx.waitForRetry();

  ctx.belfry.isBellUp = false;

  ctx.clock.advance(3_600_000);

  await ctx.runWorker('kernel.due');

  const questions = await ctx.readQuestions();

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
