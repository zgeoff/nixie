import { expect, test } from 'bun:test';
import { startDeskHost } from '../test-utils/start-desk-host.ts';

async function setupTest() {
  const desk = await startDeskHost({ suggest: { approvals: 3, windowDays: 30, quietDays: 30 } });

  return {
    desk,
    readKept: async () => {
      const kept = await desk.testHost.readKindPayloads('rules.answer-kept');

      return kept.map((payload) => payload.kind);
    },
  };
}

test('it drops the words of an answer older than the window, also in a pause', async () => {
  const ctx = await setupTest();

  await ctx.desk.answerRun('git status');
  await ctx.desk.you.act('kernel.pause', {});

  ctx.desk.clock.advance(29 * 24 * 60 * 60 * 1000);

  await ctx.desk.testHost.runWorker('rules.drop-old-answers');

  const before = await ctx.readKept();

  ctx.desk.clock.advance(2 * 24 * 60 * 60 * 1000);

  await ctx.desk.testHost.runWorker('rules.drop-old-answers');

  const after = await ctx.readKept();

  expect({ before, after }).toStrictEqual({ before: ['present'], after: ['erased'] });
});
