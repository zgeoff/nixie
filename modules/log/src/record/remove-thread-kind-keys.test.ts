import { expect, test } from 'bun:test';
import type { KyselyPlugin } from 'kysely';
import { RawNode, sql } from 'kysely';
import { startTestLog } from '../test-utils/start-test-log';
import { StaleWriterError } from '../writer/stale-writer-error';
import { readRecordAttachments } from './read-record-attachments';
import { readRecords } from './read-records';
import { removeThreadKindKeys } from './remove-thread-kind-keys';
import { writeRecords } from './write-records';

async function setupTest() {
  const testLog = await startTestLog();

  const checkpoints = { count: 0 };

  // counts each checkpoint the key store runs, which the key store's files cannot show
  const countCheckpoints: KyselyPlugin = {
    transformQuery: (args) => {
      if (RawNode.is(args.node) && args.node.sqlFragments.join('').includes('wal_checkpoint')) {
        checkpoints.count += 1;
      }

      return args.node;
    },
    transformResult: (args) => Promise.resolve(args.result),
  };

  const log = {
    ...testLog.log,
    writer: { ...testLog.writer, keys: testLog.writer.keys.withPlugin(countCheckpoints) },
  };

  return { ...testLog, log, checkpoints };
}

test('it removes the keys of only the given kinds on the thread, and leaves the other records readable', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the tide turns at four' },
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'when does the tide turn?' },
    },
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'high water 16:02' },
    },
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'side-task',
      erasable: { text: 'the ferry leaves at nine' },
    },
  ]);

  const removed = await removeThreadKindKeys(ctx.log, {
    thread: 'conversation',
    kinds: ['model.reply', 'tool_result'],
    beforeSequence: null,
  });

  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(removed).toBe(2);

  expect(read.map((entry) => [entry.record.kind, entry.record.erasable])).toStrictEqual([
    ['model.reply', { status: 'shredded' }],
    ['owner_message', { status: 'readable', fields: { text: 'when does the tide turn?' } }],
    ['tool_result', { status: 'shredded' }],
    ['model.reply', { status: 'readable', fields: { text: 'the ferry leaves at nine' } }],
  ]);
});

test('it removes the keys of only the records before the sequence', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the tide turns at four' },
    },
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the ferry leaves at nine' },
    },
  ]);

  const removed = await removeThreadKindKeys(ctx.log, {
    thread: 'conversation',
    kinds: ['model.reply'],
    beforeSequence: 2,
  });

  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(removed).toBe(1);

  expect(read.map((entry) => entry.record.erasable)).toStrictEqual([
    { status: 'shredded' },
    { status: 'readable', fields: { text: 'the ferry leaves at nine' } },
  ]);
});

test('it removes the key of a record with attachments, so its attachments read as shredded', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'a photo of the harbour' },
      attachments: [new Uint8Array([1, 2, 3])],
    },
  ]);

  await removeThreadKindKeys(ctx.log, {
    thread: 'conversation',
    kinds: ['tool_result'],
    beforeSequence: null,
  });

  const stored = await readRecordAttachments(ctx.log, [1]);

  expect(stored.get(1)).toStrictEqual({ status: 'shredded' });
});

test('it removes more keys than one delete takes with one checkpoint', async () => {
  const ctx = await setupTest();

  await writeRecords(
    ctx.log,
    Array.from({ length: 501 }, () => ({
      kind: 'model.reply' as const,
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the boat leaves at nine' },
    })),
  );

  const removed = await removeThreadKindKeys(ctx.log, {
    thread: 'conversation',
    kinds: ['model.reply'],
    beforeSequence: null,
  });

  const read = await readRecords(ctx.log, { afterSequence: 0, limit: 1000 });

  expect([removed, ctx.checkpoints.count]).toStrictEqual([501, 1]);

  expect(read.map((entry) => entry.record.erasable)).toStrictEqual(
    Array.from({ length: 501 }, () => ({ status: 'shredded' })),
  );
});

test('it runs no checkpoint and answers 0 on a thread that holds no record of the kinds', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'when does the tide turn?' },
    },
  ]);

  const removed = await removeThreadKindKeys(ctx.log, {
    thread: 'conversation',
    kinds: ['model.reply'],
    beforeSequence: null,
  });

  expect([removed, ctx.checkpoints.count]).toStrictEqual([0, 0]);
});

test('it checkpoints again on a repeat whose keys an earlier removal took', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the tide turns at four' },
    },
  ]);

  const target = {
    thread: 'conversation',
    kinds: ['model.reply'],
    beforeSequence: null,
  } as const;

  await removeThreadKindKeys(ctx.log, target);

  const removed = await removeThreadKindKeys(ctx.log, target);

  expect([removed, ctx.checkpoints.count]).toStrictEqual([0, 2]);
});

test('it refuses a stale writer and leaves every record of the kinds readable', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:aa11' },
      thread: 'conversation',
      erasable: { text: 'the tide turns at four' },
    },
  ]);

  await sql`update writer_epoch set epoch = epoch + 1`.execute(ctx.writer.db);

  const settled = await Promise.allSettled([
    removeThreadKindKeys(ctx.log, {
      thread: 'conversation',
      kinds: ['model.reply'],
      beforeSequence: null,
    }),
  ]);

  const read = await readRecords(ctx.log, { afterSequence: 0 });

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(StaleWriterError) }]);

  expect(read.map((entry) => entry.record.erasable)).toStrictEqual([
    { status: 'readable', fields: { text: 'the tide turns at four' } },
  ]);
});
