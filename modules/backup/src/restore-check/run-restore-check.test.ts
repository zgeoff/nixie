import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localDataStorage, writeDataBackup, writeRecords } from '@heynixie/log';
import { startTestLog } from '@heynixie/log/test-utils';
import { formatBackupFile } from '@heynixie/wire';
import { sql } from 'kysely';
import { seedPublishedBackupSet } from '../test-utils/seed-published-backup-set';
import { runRestoreCheck } from './run-restore-check';

async function setupTest() {
  const log = await startTestLog();

  const context = { writer: log.writer, storage: localDataStorage };
  const options = { deploymentKey: log.log.deploymentKey };
  const checkDir = join(log.dataDir, 'backup', 'restore-check');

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
    await writeDataBackup({
      storage: localDataStorage,
      dataDir: log.dataDir,
      directory: join(checkDir, 'copies'),
      onCopied: () => {},
    });

    await writeFile(
      join(checkDir, 'outcome.json'),
      formatBackupFile({
        format: 1,
        requestedAt: requestedAtMs,
        writtenAt: log.clock.now(),
        status: 'fetched',
        step: null,
      }),
    );
  };

  const readChecks = async () => {
    const result = await sql`select * from backup_restore_checks`.execute(log.writer.db);

    return result.rows;
  };

  return {
    ...log,
    context,
    options,
    checkDir,
    requestedAtMs,
    writeTexts,
    answerWithCopies,
    readChecks,
    publishSet: () => seedPublishedBackupSet(context),
    run: () => runRestoreCheck(context, options),
  };
}

test('it asks the backup job for a fetch once a set is published, and records the request', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();

  const report = await ctx.run();
  const names = await readdir(ctx.checkDir);
  const checks = await ctx.readChecks();

  expect(report).toStrictEqual({ state: 'requested' });
  expect(names).toStrictEqual(['request.json']);

  expect(checks).toStrictEqual([
    { requested_at: ctx.clock.now(), state: 'requested', finished_at: null, detail: null },
  ]);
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
  const checks = await ctx.readChecks();

  expect(report).toStrictEqual({ state: 'passed', decrypted: 2 });
  expect(existsSync(ctx.checkDir)).toBeFalse();

  expect(checks).toStrictEqual([
    {
      requested_at: ctx.clock.now() - 60_000,
      state: 'passed',
      finished_at: ctx.clock.now(),
      detail: null,
    },
  ]);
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
  const checks = await ctx.readChecks();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the text of record 1 does not decrypt',
  });

  expect(existsSync(ctx.checkDir)).toBeFalse();

  expect(checks).toMatchObject([
    { state: 'failed', detail: 'the text of record 1 does not decrypt' },
  ]);
});

test('it records a failed check when the job could not fetch the copies', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  await writeFile(
    join(ctx.checkDir, 'outcome.json'),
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

  await mkdir(join(ctx.checkDir, 'copies'), { recursive: true });
  await writeFile(join(ctx.checkDir, 'copies', 'nixie.db'), 'a copy a crash left');

  await ctx.run();

  expect(existsSync(ctx.checkDir)).toBeFalse();
});

test('it records a failed check and removes the folder when the outcome cannot be read', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  // a file nobody may read makes the read fail with a real error
  await writeFile(join(ctx.checkDir, 'outcome.json'), '{}');
  await chmod(join(ctx.checkDir, 'outcome.json'), 0);

  const report = await ctx.run();
  const checks = await ctx.readChecks();

  expect(report).toStrictEqual({
    state: 'failed',
    detail: 'the backup job could not fetch the newest copies, at step outcome',
  });

  expect(existsSync(ctx.checkDir)).toBeFalse();
  expect(checks).toMatchObject([{ state: 'failed' }]);
});

test('it ignores an outcome that answers an earlier request', async () => {
  const ctx = await setupTest();

  await ctx.publishSet();
  await ctx.run();

  await writeFile(
    join(ctx.checkDir, 'outcome.json'),
    formatBackupFile({
      format: 1,
      requestedAt: ctx.requestedAtMs - 1,
      writtenAt: ctx.clock.now(),
      status: 'fetched',
      step: null,
    }),
  );

  const report = await ctx.run();
  const checks = await ctx.readChecks();

  expect(report).toBeNull();
  expect(checks).toMatchObject([{ state: 'requested' }]);
});
