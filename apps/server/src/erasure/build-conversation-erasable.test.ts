import { expect, test } from 'bun:test';
import { runTestReset } from '../test-utils/run-test-reset';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

test('it resets a conversation that holds records while tasks run', async () => {
  const nixie = await startInProcessNixie({
    beforeStart: async (_files, seed) => {
      await seed.heldTasks();
    },
  });

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie, ['--only', 'conversations', '--yes']);
  const run = await reset.stop();

  expect({
    exitCode: reset.command.exitCode,
    isReset: run.records.some((record) => record.kind === 'log_reset'),
  }).toStrictEqual({ exitCode: 0, isReset: true });
});
