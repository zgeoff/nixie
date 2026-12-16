import { expect, onTestFinished, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { createWorkingCopy } from '../takeover/create-working-copy';
import { readTestFolderDigests, startTestSource } from '../test-utils';
import { startWorkingCopy } from './start-working-copy';

async function setupTest() {
  const source = await startTestSource();

  const start = async (keyFile = source.keyFile) => {
    const opened = await startWorkingCopy({
      dataDir: source.dataDir,
      keyFile,
      clock: source.clock,
    });

    onTestFinished(() => (opened.kind === 'started' ? opened.writer.stop() : undefined));

    return opened;
  };

  return {
    source,
    createWorkingCopy: async () =>
      createWorkingCopy({
        sourceDir: source.sourceDir,
        dataDir: source.dataDir,
        keyFile: source.keyFile,
        expectedSource: await source.readFingerprint(),
      }),
    startWorkingCopy: start,
    readOpenedLog: async () => {
      const opened = await start();

      invariant(opened.kind === 'started', `the working copy refused: ${JSON.stringify(opened)}`);

      return opened.log;
    },
  };
}

test('it reads v1 sealed history in the working copy', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const log = await ctx.readOpenedLog();
  const [read] = await readRecords(log, { afterSequence: sequence - 1, limit: 1 });

  expect(read?.record.erasable).toStrictEqual({
    status: 'readable',
    fields: { text: 'Pack the tent.' },
  });
});

test('it appends the next record after the takeover records', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const log = await ctx.readOpenedLog();
  const before = await readRecords(log, { afterSequence: 0, limit: 1000 });

  const [added] = await writeRecords(log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'owner',
      erasable: { text: 'Mend the sail.' },
    },
  ]);

  expect(added?.sequence).toBe((before.at(-1)?.record.sequence ?? 0) + 1);
});

test('it leaves the working copy as it found it when it refuses a key', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const before = await readTestFolderDigests(ctx.source.dataDir);

  await ctx.startWorkingCopy(ctx.source.otherKeyFile);

  const after = await readTestFolderDigests(ctx.source.dataDir);

  expect(after).toStrictEqual(before);
});
