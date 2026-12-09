import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { seedTranscriptRecords } from '../test-utils/seed-transcript-records';
import { modelInputAddedCodec } from './model-input-added-codec';
import { removeTranscriptKeys } from './remove-transcript-keys';

function setupTest() {
  return startTestLog();
}

test("it removes the key of every transcript record on the thread, and leaves the thread's other records and other threads readable", async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'conversation');
  await seedTranscriptRecords(ctx, 'task-tides');

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'The beans are up.' },
    },
  ]);

  const removed = await removeTranscriptKeys(ctx.log, 'conversation', null);
  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(removed).toBe(4);

  expect(
    read.map((entry) => [entry.record.thread, entry.record.kind, entry.record.erasable.status]),
  ).toStrictEqual([
    ['conversation', 'model.transcript_opened', 'shredded'],
    ['conversation', 'model.request_started', 'none'],
    ['conversation', 'model.message', 'shredded'],
    ['conversation', 'model.input_added', 'shredded'],
    ['conversation', 'model.request_started', 'none'],
    ['conversation', 'model.request_ended', 'shredded'],
    ['task-tides', 'model.transcript_opened', 'readable'],
    ['task-tides', 'model.request_started', 'none'],
    ['task-tides', 'model.message', 'readable'],
    ['task-tides', 'model.input_added', 'readable'],
    ['task-tides', 'model.request_started', 'none'],
    ['task-tides', 'model.request_ended', 'readable'],
    ['conversation', 'model.reply', 'readable'],
  ]);
});

test('it keeps the keys of the transcript records from the sequence on', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'conversation');

  const [newer] = await writeRecords(ctx.log, [
    {
      kind: modelInputAddedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: modelInputAddedCodec.encode({
        model: 'claude-test-1',
        profile: 'chat-direct',
        source: 'notice',
      }),
      erasable: {
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Rain at noon.' }] }],
      },
    },
  ]);

  invariant(newer, 'the write returns the record it made');

  const removed = await removeTranscriptKeys(ctx.log, 'conversation', newer.sequence);
  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(removed).toBe(4);
  expect(read.at(-1)?.record.erasable.status).toBe('readable');
});
