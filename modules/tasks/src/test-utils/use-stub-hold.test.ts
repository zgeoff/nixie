import { expect, test } from 'bun:test';
import { readTaskHolds } from '../gate/read-task-holds';
import { startTestTasks } from './start-test-tasks';
import { useStubHold } from './use-stub-hold';

test('it holds a task under the reason while the hold stands, and frees it after a release', async () => {
  const tasks = await startTestTasks();

  const stub = useStubHold('quota');

  stub.hold();

  const held = await readTaskHolds(tasks.writer.db, 'task-a');

  stub.release();

  const released = await readTaskHolds(tasks.writer.db, 'task-a');

  expect([held['quota'], released['quota']]).toStrictEqual([true, false]);
});
