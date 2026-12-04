import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BackupConfig } from '@heynixie/backup';
import { writeTestBackupReceipt } from '@heynixie/backup/test-utils';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { checkDatabaseCopies, localDataStorage, writeDataBackup } from '@heynixie/log/storage';
import { startTestLog } from '@heynixie/log/test-utils';
import type { Logger } from '@heynixie/logger';
import { createMemoryItem, startTestMemory } from '@heynixie/memory/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildStartState } from '../utils/build-start-state';
import { buildReadinessChecks } from './build-readiness-checks';
import { startServerBackups } from './start-server-backups';

function setupTest() {
  return {
    startBackupsHost: async () => {
      const log = await startTestLog();

      const stack = new AsyncDisposableStack();

      onTestFinished(() => stack.disposeAsync());

      const state = buildStartState({ isReady: true, reason: null });
      const logged = mock<Logger>();

      const checks = buildReadinessChecks(
        state,
        { read: () => ({ isReady: true, reason: null }) },
        log.clock,
      );

      return {
        ...log,
        state,
        logged,
        checks,
        startBackups: (backup: BackupConfig) =>
          startServerBackups({
            config: { backup },
            log: logged,
            state,
            cleanup: {
              defer: (stop) => {
                stack.defer(stop);

                return Promise.resolve();
              },
            },
            context: { log: { writer: log.writer, deploymentKey: log.log.deploymentKey } },
          }),
      };
    },

    startRestoreCheck: async () => {
      const memory = await startTestMemory();
      const root = await mkdtemp(join(tmpdir(), 'nixie-restore-check-memory-'));

      onTestFinished(() => rm(root, { recursive: true, force: true }));

      const directory = join(root, 'copies');

      const writeCopies = () =>
        writeDataBackup({
          storage: localDataStorage,
          dataDir: memory.dataDir,
          directory,
          onCopied: () => {},
        });

      const check = (deploymentKey: CryptoKey) =>
        checkDatabaseCopies({
          storage: localDataStorage,
          directory,
          deploymentKey,
          sampleSize: 10,
        });

      return { memory, writeCopies, check };
    },
  };
}

test('it reports backups ready when the deployment turns them off', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: false, intervalMs: 3_600_000 });

  const report = await ctx.checks.dependencies.backups();

  expect(report).toStrictEqual({ isReady: true, reason: null });
});

test('it reports backups unready once no receipt arrives within twice the interval', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  ctx.clock.advance(7_200_000);

  const report = await ctx.checks.dependencies.backups();

  expect(report).toStrictEqual({
    isReady: false,
    reason: 'no backup set has published in the last 120 minutes',
    details: { newest_set_age_seconds: 7200, last_upload_at: null },
  });
});

test('it reports backups ready again once a published receipt arrives', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  const startedAt = ctx.clock.now();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  ctx.clock.advance(7_200_000);

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.notice_raised') &&
      ctx.clock.countPending() === 1,
  );

  await writeTestBackupReceipt(ctx.dataDir, { sequence: 1, status: 'published' });

  ctx.clock.advance(60_000);

  await waitForCondition(() =>
    ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_published'),
  );

  const report = await ctx.checks.dependencies.backups();

  expect(report).toStrictEqual({
    isReady: true,
    reason: null,
    details: {
      newest_set_age_seconds: 0,
      last_upload_at: new Date(startedAt + 7_260_000).toISOString(),
    },
  });
});

test('it keeps the last backup health in readiness after a pass that fails to read it', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  await ctx.writer.db.schema.dropTable('backup_notices').execute();

  ctx.clock.advance(60_000);

  await waitForCondition(() =>
    ctx.logged.mock.calls.some((call) => call[0] === 'backup.pass_failed'),
  );

  const report = await ctx.checks.dependencies.backups();

  expect(report).toStrictEqual({
    isReady: true,
    reason: null,
    details: { newest_set_age_seconds: 60, last_upload_at: null },
  });
});

test('it logs a notice for a set with no receipt an interval after it staged', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  ctx.clock.advance(3_600_000);

  await waitForCondition(() =>
    ctx.logged.mock.calls.some((call) => call[0] === 'backup.notice_raised'),
  );

  expect(ctx.logged.mock.calls.filter((call) => call[0] === 'backup.notice_raised')).toStrictEqual([
    ['backup.notice_raised', { sequence: 1, cause: 'missing' }, 'warn'],
  ]);
});

test('it logs a restore check request once a set is published', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  await writeTestBackupReceipt(ctx.dataDir, { sequence: 1, status: 'published' });

  ctx.clock.advance(60_000);

  await waitForCondition(() =>
    ctx.logged.mock.calls.some((call) => call[0] === 'backup.restore_check_requested'),
  );

  expect(
    ctx.logged.mock.calls.filter((call) => call[0] === 'backup.restore_check_requested'),
  ).toStrictEqual([['backup.restore_check_requested']]);
});

test('it passes copies whose memory versions decrypt', async () => {
  const base = setupTest();

  const ctx = await base.startRestoreCheck();

  await createMemoryItem(ctx.memory.store, { text: 'Water the tomatoes on Sundays.' });

  await ctx.writeCopies();

  const result = await ctx.check(ctx.memory.deploymentKey);

  expect(result).toStrictEqual({ status: 'passed', decrypted: 1 });
});

test('it fails copies whose memory keys the deployment key cannot unwrap', async () => {
  const base = setupTest();

  const ctx = await base.startRestoreCheck();

  await createMemoryItem(ctx.memory.store, { text: 'Water the tomatoes on Sundays.' });

  await ctx.writeCopies();

  const otherKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const result = await ctx.check(otherKey);

  expect(result).toStrictEqual({
    status: 'failed',
    problems: [
      expect.stringMatching(/^the text of version 1 of memory item .+ does not decrypt$/u),
    ],
  });
});

test('it stages a forget set after the vault records that it destroyed keys', async () => {
  const base = setupTest();

  const ctx = await base.startBackupsHost();

  await ctx.startBackups({ isEnabled: true, intervalMs: 3_600_000 });

  await waitForCondition(
    () =>
      ctx.logged.mock.calls.some((call) => call[0] === 'backup.set_staged') &&
      ctx.clock.countPending() === 1,
  );

  await withWriteTransaction(ctx.writer, (tx) =>
    writeRecordsInTransaction(tx, ctx.log, [
      {
        kind: 'vault.keys_destroyed',
        definitions: { snapshotHash: 'sha256:aa11' },
        payload: { entryID: null, cause: 'lock' },
      },
    ]),
  );

  ctx.clock.advance(60_000);

  await waitForCondition(
    () => ctx.logged.mock.calls.filter((call) => call[0] === 'backup.set_staged').length === 2,
  );

  const kinds = ctx.logged.mock.calls
    .filter((call) => call[0] === 'backup.set_staged')
    .map((call) => call[1]?.['kind']);

  expect(kinds).toStrictEqual(['scheduled', 'forget']);
});
