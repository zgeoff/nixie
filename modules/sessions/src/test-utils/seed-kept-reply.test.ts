import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { seedKeptReply } from './seed-kept-reply';
import { startTestTasks } from './start-test-tasks';

test('it leaves a kept reply with its text on the thread', async () => {
  const tasks = await startTestTasks();

  const record = await seedKeptReply(tasks.context, {
    thread: 'conversation',
    text: 'The beans go in the east bed.',
  });

  const entries = await readRecords(tasks.context.log, {
    afterSequence: 0,
    kinds: ['model.reply'],
  });

  expect(
    entries.map((entry) => ({
      sequence: entry.record.sequence,
      thread: entry.record.thread,
      isKept: entry.record.payload['isKept'],
      erasable: entry.record.erasable,
    })),
  ).toStrictEqual([
    {
      sequence: record.sequence,
      thread: 'conversation',
      isKept: true,
      erasable: { status: 'readable', fields: { text: 'The beans go in the east bed.' } },
    },
  ]);
});
