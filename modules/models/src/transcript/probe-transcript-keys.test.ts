import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { seedTranscriptRecords } from '../test-utils/seed-transcript-records';
import { probeTranscriptKeys } from './probe-transcript-keys';
import { removeTranscriptKeys } from './remove-transcript-keys';

function setupTest() {
  return startTestLog();
}

test('it finds a key on a thread with a transcript', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');

  const isHeld = await probeTranscriptKeys(ctx.log, 'task-tides');

  expect(isHeld).toBe(true);
});

test('it finds no key on a thread whose only keyed records are of other kinds', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'conversation');

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-tides',
      erasable: { text: 'The beans are up.' },
    },
  ]);

  const isHeld = await probeTranscriptKeys(ctx.log, 'task-tides');

  expect(isHeld).toBe(false);
});

test('it finds no key on a thread whose transcript keys are gone, though its records keep their key IDs', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');
  await removeTranscriptKeys(ctx.log, 'task-tides', null);

  const isHeld = await probeTranscriptKeys(ctx.log, 'task-tides');

  expect(isHeld).toBe(false);
});
