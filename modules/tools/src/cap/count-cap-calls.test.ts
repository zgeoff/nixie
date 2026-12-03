import { expect, test } from 'bun:test';
import { nixieSchema } from '@heynixie/db/migration';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { setupTestLog } from '../test-utils/setup-test-log';
import { toolCalledCodec } from '../tool-called-codec';
import { countCapCalls } from './count-cap-calls';

async function setupTest() {
  const started = await setupTestLog();

  const migration = nixieSchema.migrations.find(
    (candidate) => candidate.name === 'store tool names in one style',
  );

  invariant(migration);

  return {
    ...started,
    writeCall: (tool: string) =>
      writeRecords(started.log, [
        {
          kind: toolCalledCodec.kind,
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'task-1',
          payload: toolCalledCodec.encode({
            callID: crypto.randomUUID(),
            runID: 'run-1',
            toolUseID: null,
            tool,
            taskRunID: 'task-run-1',
          }),
        },
      ]),
    runMigration: () => withWriteTransaction(started.log.writer, (tx) => migration.up(tx)),
    countCalls: (tool: string) =>
      withWriteTransaction(started.log.writer, (tx) =>
        countCapCalls(tx, {
          thread: 'task-1',
          taskRunID: 'task-run-1',
          tool,
          beforeSequence: Number.MAX_SAFE_INTEGER,
        }),
      ),
  };
}

test('it counts a call that was recorded under an old tool name against the cap of the renamed tool', async () => {
  const ctx = await setupTest();

  await ctx.writeCall('tasks.list');
  await ctx.writeCall('task.list');
  await ctx.writeCall('time.now');
  await ctx.runMigration();

  const count = await ctx.countCalls('task.list');

  expect(count).toBe(2);
});
