import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { createConversationTask } from '../conversation/create-conversation-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { TasksTables } from '../types';
import { writeInboxRecordsInTransaction } from './write-inbox-records-in-transaction';

async function setupTest() {
  const tasks = await startTestTasks();

  const db = tasks.writer.db.$extendTables<TasksTables>();

  return { ...tasks, db };
}

test('it wakes a waiting task once the caller commits its transaction', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeInboxRecordsInTransaction(tx, ctx.context, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        erasable: { text: 'what is on today?' },
      },
    ]),
  );

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'last_inbox_sequence'])
    .executeTakeFirstOrThrow();

  expect(task).toStrictEqual({ state: 'ready', last_inbox_sequence: 2 });
});

test('it writes no message when the caller rolls its transaction back', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const write = withWriteTransaction(ctx.writer, async (tx) => {
    await writeInboxRecordsInTransaction(tx, ctx.context, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
      },
    ]);

    throw new Error('the caller failed after the write');
  });

  await write.catch(() => {});

  const records = await readRecords(ctx.context.log, { afterSequence: 0 });

  await expect(write).rejects.toThrowWithMessage(Error, 'the caller failed after the write');

  expect(records.map((read) => read.record.kind)).toStrictEqual(['task.created']);
});

test('it refuses a record of a kind outside the inbox', async () => {
  const ctx = await setupTest();

  const write = withWriteTransaction(ctx.writer, (tx) =>
    writeInboxRecordsInTransaction(tx, ctx.context, [
      {
        kind: 'turn_finished',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
      },
    ]),
  );

  await write.catch(() => {});

  await expect(write).rejects.toThrowWithMessage(
    Error,
    'a turn_finished record is not an inbox record',
  );
});
