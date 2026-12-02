import { expect, test } from 'bun:test';
import { readVoidedReplies } from '@heynixie/models';
import { startTestMemory } from './start-test-memory';
import { writeReplyRecord } from './write-reply-record';
import { writeReplyVoidedRecord } from './write-reply-voided-record';

test('it voids the reply at the sequence', async () => {
  const memory = await startTestMemory();
  const reply = await writeReplyRecord(memory.log, 'Bread is ready.');

  await writeReplyVoidedRecord(memory.log, reply);

  const voided = await readVoidedReplies(memory.log.writer.db, [reply]);

  expect([...voided]).toStrictEqual([[reply, 'turn_dropped']]);
});
