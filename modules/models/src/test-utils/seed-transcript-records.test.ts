import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { seedTranscriptRecords } from './seed-transcript-records';

function setupTest() {
  return startTestLog();
}

test('it writes a transcript on the thread whose records each decode', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'conversation');

  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(
    read.map((entry) => [entry.record.thread, entry.record.kind, entry.record.erasable.status]),
  ).toStrictEqual([
    ['conversation', 'model.transcript_opened', 'readable'],
    ['conversation', 'model.request_started', 'none'],
    ['conversation', 'model.message', 'readable'],
    ['conversation', 'model.input_added', 'readable'],
    ['conversation', 'model.request_started', 'none'],
    ['conversation', 'model.request_ended', 'readable'],
  ]);
});
