import { expect, test } from 'bun:test';
import { buildBootSeeder } from '../test-utils/build-seeder';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const nixie = await startInProcessNixie();

  return { nixie, seed: buildBootSeeder(nixie) };
}

test('it removes at start the transcript keys of a task that ended with no sandbox for the sweep to find', async () => {
  const ctx = await setupTest();

  await ctx.nixie.waitForLogEvent('ready');

  ctx.nixie.signalStop();

  await ctx.nixie.exited;

  const taskID = await ctx.seed.endedTaskTranscript();

  const again = ctx.nixie.startAgain();

  await again.waitForLogEvent('ready');

  again.signalStop();

  const exited = await again.waitForExit();

  expect(
    exited.records
      .filter((record) => record.thread === taskID && record.kind === 'model.message')
      .map((record) => record.erasable.status),
  ).toStrictEqual(['shredded']);
});
