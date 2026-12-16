import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createWorkingCopy } from '../takeover/create-working-copy';
import { buildTestDestination, startTestSource } from '../test-utils';
import { runDeliveryPass } from './run-delivery-pass';
import { startWorkingCopy } from './start-working-copy';

async function setupTest() {
  const source = await startTestSource();

  const receiver = buildTestDestination();

  return {
    source,
    receiver,
    readOpenedLog: async () => {
      await createWorkingCopy({
        sourceDir: source.sourceDir,
        dataDir: source.dataDir,
        keyFile: source.keyFile,
        expectedSource: await source.readFingerprint(),
        holdSources: [],
      });

      const opened = await startWorkingCopy({
        dataDir: source.dataDir,
        keyFile: source.keyFile,
        clock: source.clock,
      });

      invariant(opened.kind === 'started', `the working copy refused: ${JSON.stringify(opened)}`);
      onTestFinished(() => opened.writer.stop());

      return opened.log;
    },
  };
}

test('it sends the later reminders when the destination refuses an earlier one', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const first = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  const second = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:06:00.000Z');

  await ctx.source.stop();

  const log = await ctx.readOpenedLog();

  ctx.receiver.rejectKey(first.key);
  ctx.source.clock.advance(600_000);

  const pass = await runDeliveryPass(log, ctx.receiver.destination, new AbortController().signal);

  expect(pass).toStrictEqual({ sent: [second.key], failed: [first.key] });
});
