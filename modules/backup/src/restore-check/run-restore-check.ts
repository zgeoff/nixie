import { join } from 'node:path';
import { checkDatabaseCopies, withWriteTransaction } from '@heynixie/log';
import {
  formatBackupFile,
  parseBackupFile,
  restoreCheckLayout,
  restoreCheckOutcomeSchema,
} from '@heynixie/wire';
import { getBackupStagingDir } from '../backup/get-backup-staging-dir';
import type { BackupContext, BackupTables, RestoreCheckOptions } from '../types';
import type { RestoreCheckOutcomeRead } from './pick-restore-check-step';
import { pickRestoreCheckStep } from './pick-restore-check-step';

export type RestoreCheckReport =
  | { readonly state: 'requested' }
  | { readonly state: 'passed'; readonly decrypted: number }
  | { readonly state: 'failed'; readonly detail: string };

// Asks the backup job for a fetch of the newest copies when a check is due, and checks the copies
// once the job has put them in the staging folder. Nothing here opens the live databases: the check
// opens the fetched copies read-only, and removes them once the result is recorded.
export async function runRestoreCheck(
  context: BackupContext,
  options: RestoreCheckOptions,
): Promise<RestoreCheckReport | null> {
  const files = context.storage.files;
  const directory = join(getBackupStagingDir(context.writer.dataDir), restoreCheckLayout.directory);
  const db = context.writer.db.$extendTables<BackupTables>();
  const nowMs = context.writer.clock.now();

  const latest = await db
    .selectFrom('backup_restore_checks')
    .select(['requested_at', 'state', 'finished_at'])
    .orderBy('requested_at', 'desc')
    .executeTakeFirst();

  // a folder with no request row is what a stop between the two writes leaves
  if (latest?.state !== 'requested') {
    await files.removeFile(directory);
  }

  const published = await db
    .selectFrom('backup_sets')
    .select('sequence')
    .where('state', '=', 'published')
    .limit(1)
    .executeTakeFirst();

  const outcome: RestoreCheckOutcomeRead =
    latest?.state === 'requested' ? await readOutcome(context, directory) : { status: 'none' };

  const pick = pickRestoreCheckStep({
    latest:
      latest === undefined
        ? null
        : { requestedAt: latest.requested_at, state: latest.state, finishedAt: latest.finished_at },
    hasPublishedSet: published !== undefined,
    outcome,
    nowMs,
  });

  if (pick.step === 'wait') {
    return null;
  }

  if (pick.step === 'request') {
    await files.createDirectories(directory);

    await files.writeFile(
      join(directory, restoreCheckLayout.request),
      formatBackupFile({ format: 1, requestedAt: nowMs }),
    );

    await withWriteTransaction(context.writer, async (tx) => {
      await tx
        .$extendTables<BackupTables>()
        .insertInto('backup_restore_checks')
        .values({ requested_at: nowMs, state: 'requested', finished_at: null, detail: null })
        .execute();
    });

    return { state: 'requested' };
  }

  const report =
    pick.step === 'fail'
      ? { state: 'failed' as const, detail: pick.detail }
      : await checkCopies(context, options, join(directory, restoreCheckLayout.copies));

  await withWriteTransaction(context.writer, async (tx) => {
    await tx
      .$extendTables<BackupTables>()
      .updateTable('backup_restore_checks')
      .set({
        state: report.state,
        finished_at: nowMs,
        detail: report.state === 'failed' ? report.detail : null,
      })
      .where('requested_at', '=', latest?.requested_at ?? nowMs)
      .execute();
  });

  await files.removeFile(directory);

  return report;
}

async function readOutcome(
  context: BackupContext,
  directory: string,
): Promise<RestoreCheckOutcomeRead> {
  const path = join(directory, restoreCheckLayout.outcome);
  const files = context.storage.files;

  const isAnswered = await files.probeFile(path);

  if (!isAnswered) {
    return { status: 'none' };
  }

  const text = await files.readText(path);

  const parsed = parseBackupFile(text, restoreCheckOutcomeSchema);

  if ('refused' in parsed) {
    return { status: 'failed', step: 'outcome' };
  }

  return parsed.value.status === 'fetched'
    ? { status: 'fetched' }
    : { status: 'failed', step: parsed.value.step ?? 'unknown' };
}

// How many records with sealed text each check decrypts.
const sampleSize = 20;

async function checkCopies(
  context: BackupContext,
  options: RestoreCheckOptions,
  copies: string,
): Promise<RestoreCheckReport> {
  try {
    const result = await checkDatabaseCopies({
      storage: context.storage,
      directory: copies,
      deploymentKey: options.deploymentKey,
      sampleSize,
    });

    return result.status === 'passed'
      ? { state: 'passed', decrypted: result.decrypted }
      : { state: 'failed', detail: result.problems.join('; ') };
  } catch (error) {
    return {
      state: 'failed',
      detail: `the check of the copies stopped: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
