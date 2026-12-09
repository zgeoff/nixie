import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';
import { readOpenRun } from '@heynixie/tasks/runs';
import { claimTask } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { buildSeeder } from '../test-utils/build-seeder';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { buildTurnsMeter } from './build-turns-meter';

async function setupTest() {
  const tasks = await startTestTasks();

  const seed = buildSeeder(tasks);

  const starter = await seed.conversationStep();

  const taskID = await seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const claim = await claimTask(tasks.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim, 'the started task is ready to claim');

  const run = await readOpenRun(tasks.context.log.writer.db, taskID);

  invariant(run, 'the claim opened a task run');

  return {
    tasks,
    run,
    readTurns: () => buildTurnsMeter().read(tasks.context, run),
  };
}

test('it counts each model turn of the task run', async () => {
  const ctx = await setupTest();

  const turn = {
    kind: modelTurnEndedCodec.kind,
    definitions: { snapshotHash: 'sha256:test' },
    thread: ctx.run.taskID,
    payload: modelTurnEndedCodec.encode({
      model: 'claude-test',
      profile: 'task-direct',
      stopReason: 'end_turn',
      turns: 1,
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      pinnedCore: [],
      retrieved: [],
      invalidatedThrough: 0,
      sessionImageBytes: 0,
      sessionImageCount: 0,
    }),
  };

  await writeRecords(ctx.tasks.context.log, [turn, turn]);

  const turns = await ctx.readTurns();

  expect(turns).toBe(2);
});
