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

test('it points the message and the failed request of a later thread at the requests on that thread', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'conversation');
  await seedTranscriptRecords(ctx, 'task-tides');

  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(
    read
      .filter((entry) => entry.record.thread === 'task-tides')
      .map((entry) => [entry.record.sequence, entry.record.kind, entry.record.payload['request']]),
  ).toStrictEqual([
    [7, 'model.transcript_opened', undefined],
    [8, 'model.request_started', undefined],
    [9, 'model.message', 8],
    [10, 'model.input_added', undefined],
    [11, 'model.request_started', undefined],
    [12, 'model.request_ended', 11],
  ]);
});
