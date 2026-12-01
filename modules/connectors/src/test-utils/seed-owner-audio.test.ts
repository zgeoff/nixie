import { expect, test } from 'bun:test';
import { readOwnerAudio } from '@heynixie/tasks/inbox';
import { seedOwnerAudio } from './seed-owner-audio';
import { startTestLog } from './start-test-log';

async function setupTest() {
  const log = await startTestLog();

  return { log, seed: (audio: Parameters<typeof seedOwnerAudio>[1]) => seedOwnerAudio(log, audio) };
}

test('it writes an owner message that holds the audio file, and returns its sequence', async () => {
  const ctx = await setupTest();

  const sequence = await ctx.seed({
    thread: 'conversation',
    bytes: Uint8Array.of(1, 2, 3),
    durationSeconds: 5,
  });

  const stored = await readOwnerAudio(ctx.log, { thread: 'conversation', sequence, position: 0 });

  expect(stored).toStrictEqual({
    mediaType: 'audio/mpeg',
    durationSeconds: 5,
    bytes: Uint8Array.of(1, 2, 3),
  });
});

test('it takes the media type of the file from its input', async () => {
  const ctx = await setupTest();

  const sequence = await ctx.seed({
    thread: 'conversation',
    bytes: Uint8Array.of(1),
    durationSeconds: 5,
    mediaType: 'audio/wav',
  });

  const stored = await readOwnerAudio(ctx.log, { thread: 'conversation', sequence, position: 0 });

  expect(stored?.mediaType).toBe('audio/wav');
});
