import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeRecords } from '@heynixie/log/records';
import { localDataStorage, writeDataBackup } from '@heynixie/log/storage';
import { startTestLog } from '@heynixie/log/test-utils';
import { formatBackupFile, restoreCheckLayout } from '@heynixie/wire/backup';
import { seedPublishedBackupSet } from '../test-utils/seed-published-backup-set';
import { readRestoreCheckRecord } from './read-restore-check-record';
import { runRestoreCheck } from './run-restore-check';

async function setupTest() {
  const log = await startTestLog();

  const context = { writer: log.writer, storage: localDataStorage };
  const options = { deploymentKey: log.log.deploymentKey };
  const checkDir = join(log.dataDir, 'backup', 'restore-check');
  const fetchDir = join(log.dataDir, 'backup', 'restore-check-fetch');

  const writeTexts = (texts: readonly string[]) =>
    writeRecords(
      log.log,
      texts.map((text) => ({
        kind: 'owner_message' as const,
        definitions: { snapshotHash: 'sha256:aa11' },
        erasable: { text },
      })),
    );

  const requestedAtMs = log.clock.now();

  // what the backup job leaves in the folder once it has fetched the newest pair
  const answerWithCopies = async () => {
    await mkdir(fetchDir, { recursive: true });

    await writeDataBackup({
      storage: localDataStorage,
      dataDir: log.dataDir,
      directory: join(fetchDir, 'copies'),
      onCopied: () => {},
    });

    await writeFile(
      join(fetchDir, restoreCheckLayout.outcome(requestedAtMs)),
      formatBackupFile({
        format: 1,
        requestedAt: requestedAtMs,
        writtenAt: log.clock.now(),
        status: 'fetched',
        step: null,
      }),
    );
  };

  const readRecord = () => readRestoreCheckRecord(context);

  return {
    ...log,
    context,
    options,
    checkDir,
    fetchDir,
    requestedAtMs,
    writeTexts,
    answerWithCopies,
    readRecord,
    publishSet: () => seedPublishedBackupSet(context),
    run: () => runRestoreCheck(context, options),
  };
}

test('it asks the backup job for a fetch once a set is published, and records the request', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();

  const report = await ctx.run();
  const names = await readdir(ctx.checkDir);
  const record = await ctx.readRecord();

  expect(report).toStrictEqual({ state: 'requested' });
  expect(names).toStrictEqual(['request.json']);

  expect(record).toStrictEqual({
    format: 1,
    requestedAt: ctx.clock.now(),
    state: 'requested',
    finishedAt: null,
    detail: null,
  });
});

test('it asks for nothing while no set is published', async () => {
  const ctx = await setupTest();
  const report = await ctx.run();

  expect(report).toBeNull();
  expect(existsSync(ctx.checkDir)).toBeFalse();
});

test('it asks for nothing while the job has not answered', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  ctx.clock.advance(60_000);

  const report = await ctx.run();

  expect(report).toBeNull();
});

test('it records a passed check, and removes the scratch copies', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.writeTexts(['first', 'second']);
  await ctx.run();
  await ctx.answerWithCopies();

  ctx.clock.advance(60_000);

  const report = await ctx.run();
  const record = await ctx.readRecord();

  expect(report).toStrictEqual({ state: 'passed', decrypted: 2 });
  expect(existsSync(ctx.checkDir)).toBeFalse();
  expect(existsSync(ctx.fetchDir)).toBeFalse();

  expect(record).toStrictEqual({
    format: 1,
    requestedAt: ctx.clock.now() - 60_000,
    state: 'passed',
    finishedAt: ctx.clock.now(),
    detail: null,
  });
});

test('it records a failed check with the reason, and removes the scratch copies', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.writeTexts(['first']);
  await ctx.run();
  await ctx.answerWithCopies();

  const otherKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const report = await runRestoreCheck(ctx.context, { deploymentKey: otherKey });
  const record = await ctx.readRecord();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the text of record 1 does not decrypt',
  });

  expect(existsSync(ctx.checkDir)).toBeFalse();

  expect(record).toMatchObject({
    state: 'failed',
    detail: 'the text of record 1 does not decrypt',
  });
});

test('it records a failed check when the job could not fetch the copies', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  await mkdir(ctx.fetchDir, { recursive: true });

  await writeFile(
    join(ctx.fetchDir, restoreCheckLayout.outcome(ctx.requestedAtMs)),
    formatBackupFile({
      format: 1,
      requestedAt: ctx.requestedAtMs,
      writtenAt: ctx.clock.now(),
      status: 'failed',
      step: 'list',
    }),
  );

  const report = await ctx.run();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the backup job could not fetch the newest copies, at step list',
  });

  expect(existsSync(ctx.checkDir)).toBeFalse();
});

test('it records a failed check when the job answers nothing for a day', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  ctx.clock.advance(86_400_001);

  const report = await ctx.run();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the backup job did not answer the request within a day',
  });
});

test('it asks again 30 days after a passed check', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.writeTexts(['first']);
  await ctx.run();
  await ctx.answerWithCopies();

  const first = await ctx.run();

  ctx.clock.advance(2_592_000_000);

  const report = await ctx.run();

  expect(first).toStrictEqual({ state: 'passed', decrypted: 1 });
  expect(report).toStrictEqual({ state: 'requested' });
});

test('it removes a leftover folder that no request row owns', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.checkDir), { recursive: true });
  await mkdir(join(ctx.fetchDir, 'copies'), { recursive: true });
  await writeFile(join(ctx.fetchDir, 'copies', 'nixie.db'), 'a copy a crash left');

  await ctx.run();

  expect(existsSync(ctx.checkDir)).toBeFalse();
  expect(existsSync(ctx.fetchDir)).toBeFalse();
});

test('it records a failed check and removes the folder when the outcome cannot be read', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  // a file nobody may read makes the read fail with a real error
  await mkdir(ctx.fetchDir, { recursive: true });

  const outcomePath = join(ctx.fetchDir, restoreCheckLayout.outcome(ctx.requestedAtMs));

  await writeFile(outcomePath, '{}');
  await chmod(outcomePath, 0);

  const report = await ctx.run();
  const record = await ctx.readRecord();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the backup job could not fetch the newest copies, at step outcome',
  });

  expect(existsSync(ctx.checkDir)).toBeFalse();
  expect(record).toMatchObject({ state: 'failed' });
});

test('it ignores an outcome that answers an earlier request', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  await mkdir(ctx.fetchDir, { recursive: true });

  await writeFile(
    join(ctx.fetchDir, restoreCheckLayout.outcome(ctx.requestedAtMs - 1)),
    formatBackupFile({
      format: 1,
      requestedAt: ctx.requestedAtMs - 1,
      writtenAt: ctx.clock.now(),
      status: 'fetched',
      step: null,
    }),
  );

  const report = await ctx.run();
  const record = await ctx.readRecord();

  expect(report).toBeNull();
  expect(record).toMatchObject({ state: 'requested' });
});

test('it ignores an outcome whose body answers an earlier request than its name', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  await mkdir(ctx.fetchDir, { recursive: true });

  await writeFile(
    join(ctx.fetchDir, restoreCheckLayout.outcome(ctx.requestedAtMs)),
    formatBackupFile({
      format: 1,
      requestedAt: ctx.requestedAtMs - 1,
      writtenAt: ctx.clock.now(),
      status: 'fetched',
      step: null,
    }),
  );

  const report = await ctx.run();
  const record = await ctx.readRecord();

  expect(report).toBeNull();
  expect(record).toMatchObject({ state: 'requested' });
});
