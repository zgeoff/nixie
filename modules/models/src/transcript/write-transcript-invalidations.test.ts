import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { readRecords, withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { modelSessionInvalidatedCodec } from '../session/model-session-invalidated-codec';
import { modelSessionSummarizedCodec } from '../session/model-session-summarized-codec';
import { seedTranscriptRecords } from '../test-utils/seed-transcript-records';
import { probeTranscriptKeys } from './probe-transcript-keys';
import { removeTranscriptKeys } from './remove-transcript-keys';
import { writeTranscriptInvalidations } from './write-transcript-invalidations';

async function setupTest() {
  const testLog = await startTestLog();

  const context = { log: testLog.log, definitions: () => ({ snapshotHash: 'sha256:test' }) };

  return {
    ...testLog,
    writeTranscriptInvalidations: () =>
      withWriteTransaction(testLog.log.writer, (tx) => writeTranscriptInvalidations(context, tx)),
    probeTranscriptKeys: (thread: string) => probeTranscriptKeys(testLog.log, thread),
    readInvalidations: async (): Promise<readonly LogRecord[]> => {
      const entries = await readRecords(testLog.log, {
        afterSequence: 0,
        kinds: [modelSessionInvalidatedCodec.kind],
      });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it removes the transcript keys of a thread and writes one scoped invalidation there', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');

  const threads = await ctx.writeTranscriptInvalidations();
  const invalidations = await ctx.readInvalidations();

  expect({
    threads,
    invalidations: invalidations.map((record) => [record.thread, record.payload]),
    isHeld: await ctx.probeTranscriptKeys('task-tides'),
  }).toStrictEqual({
    threads: ['task-tides'],
    invalidations: [['task-tides', { scope: 'transcript' }]],
    isHeld: false,
  });
});

test('it writes nothing on a thread that holds no transcript record', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'The beans are up.' },
    },
  ]);

  const threads = await ctx.writeTranscriptInvalidations();

  expect({ threads, invalidations: await ctx.readInvalidations() }).toStrictEqual({
    threads: [],
    invalidations: [],
  });
});

test('it invalidates a thread whose opening lost its key with no newer invalidation', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');
  await removeTranscriptKeys(ctx.log, 'task-tides', null);

  const threads = await ctx.writeTranscriptInvalidations();

  expect(threads).toStrictEqual(['task-tides']);
});

test('it writes nothing on a second call', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');
  await seedTranscriptRecords(ctx, 'conversation');

  await ctx.writeTranscriptInvalidations();

  const threads = await ctx.writeTranscriptInvalidations();
  const invalidations = await ctx.readInvalidations();

  expect({ threads, invalidations: invalidations.length }).toStrictEqual({
    threads: [],
    invalidations: 2,
  });
});

test('it removes the transcript keys of an ended task whose own invalidation came before their removal', async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');

  await writeRecords(ctx.log, [
    {
      kind: modelSessionInvalidatedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-tides',
      payload: modelSessionInvalidatedCodec.encode({ scope: 'task_end' }),
    },
  ]);

  const threads = await ctx.writeTranscriptInvalidations();

  expect({ threads, isHeld: await ctx.probeTranscriptKeys('task-tides') }).toStrictEqual({
    threads: ['task-tides'],
    isHeld: false,
  });
});

test("it leaves a thread's summary readable", async () => {
  const ctx = await setupTest();

  await seedTranscriptRecords(ctx, 'task-tides');

  const [summary] = await writeRecords(ctx.log, [
    {
      kind: modelSessionSummarizedCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'task-tides',
      payload: modelSessionSummarizedCodec.encode({
        model: 'claude-test-1',
        profile: 'chat-direct',
        throughSequence: 4,
        boundary: { sessionID: 'session-1', messageID: 'message-1' },
        trigger: 'threshold',
        summaryTokens: 120,
        isCut: false,
      }),
      erasable: { summary: 'The beans went in on the north bed.' },
    },
  ]);

  await ctx.writeTranscriptInvalidations();

  const [read] = await readRecords(ctx.log, {
    afterSequence: 0,
    sequences: [summary?.sequence ?? 0],
    limit: 1,
  });

  expect(read?.record.erasable.status).toBe('readable');
});
