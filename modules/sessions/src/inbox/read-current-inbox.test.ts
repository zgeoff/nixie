import { expect, test } from 'bun:test';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { readInbox } from '@heynixie/tasks/inbox';
import { createConversationTask, writeInboxRecords } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readCurrentInbox } from './read-current-inbox';

async function setupTest() {
  const tasks = await startTestTasks();

  return tasks;
}

test('it reads a message whose key a forget deleted after the first read as forgotten', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const [message] = await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'The shed code is 4417.' },
    },
  ]);

  invariant(message);

  const read = await readInbox(ctx.context, 'conversation');

  await removeTestRecordKey(ctx.context.log, message.sequence);

  const current = await readCurrentInbox(ctx.context, read);

  expect(read.map((record) => record.erasable.status)).toStrictEqual(['readable']);
  expect(current.map((record) => record.erasable)).toStrictEqual([{ status: 'shredded' }]);
});

test('it reads every record still readable as it was, in order', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'The shed code is 4417.' },
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'And the gate code is 9902.' },
    },
  ]);

  const read = await readInbox(ctx.context, 'conversation');
  const current = await readCurrentInbox(ctx.context, read);

  expect(current).toStrictEqual(read);
});
