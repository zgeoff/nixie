import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { runTestReset } from '../test-utils/run-test-reset';
import type { HeldTasks } from '../test-utils/seed-held-tasks';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

test('it resets a conversation that holds records, and cleans the session of each open task first', async () => {
  const seeded: { tasks?: HeldTasks } = {};

  const nixie = await startInProcessNixie({
    beforeStart: async (_files, seed) => {
      seeded.tasks = await seed.heldTasks();
    },
  });

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie, ['--only', 'conversations', '--yes']);
  const run = await reset.stop();

  invariant(seeded.tasks, 'the seed started the tasks');

  const tasks = seeded.tasks;

  const cleaned = run.records
    .filter((record) => record.kind === 'model.session_cleanup_completed')
    .map((record) => record.thread);

  expect({
    exitCode: reset.command.exitCode,
    isReset: run.records.some((record) => record.kind === 'log_reset'),
    cleaned,
  }).toStrictEqual({
    exitCode: 0,
    isReset: true,
    cleaned: expect.toIncludeSameMembers([tasks.heldID, tasks.pausedID]),
  });
});
