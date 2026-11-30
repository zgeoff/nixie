import { join } from 'node:path';
import { checkDatabaseCopies } from '@heynixie/log/storage';
import {
  formatBackupFile,
  parseBackupFile,
  restoreCheckLayout,
  restoreCheckOutcomeSchema,
} from '@heynixie/wire/backup';
import { getBackupStagingDir } from '../backup/get-backup-staging-dir';
import type { BackupContext, BackupTables, RestoreCheckOptions } from '../types';
import type { RestoreCheckOutcomeRead } from './pick-restore-check-step';
import { pickRestoreCheckStep } from './pick-restore-check-step';
import { readRestoreCheckRecord } from './read-restore-check-record';
import { writeRestoreCheckRecord } from './write-restore-check-record';

export type RestoreCheckReport =
  | { readonly state: 'requested' }
  | { readonly state: 'passed'; readonly decrypted: number }
  | { readonly state: 'failed'; readonly detail: string };

// Asks the backup job for a fetch of the newest copies when a check is due, and checks the copies
// once the job has put them in the staging folder, read-only. It writes nothing to the live
// database: the record of each request and its result is a file in the staging folder.
export async function runRestoreCheck(
  context: BackupContext,
  options: RestoreCheckOptions,
): Promise<RestoreCheckReport | null> {
  const files = context.storage.files;
  const stagingDir = getBackupStagingDir(context.writer.dataDir);
  const directory = join(stagingDir, restoreCheckLayout.directory);
  const fetchDirectory = join(stagingDir, restoreCheckLayout.fetchDirectory);
  const nowMs = context.writer.clock.now();

  const latest = await readRestoreCheckRecord(context);

  // folders with no requested record are what a stop between the two writes leaves, or a job that
  // answered a request after nixie ended it
  if (latest?.state !== 'requested') {
    await files.removeFile(directory);
    await files.removeFile(fetchDirectory);
  }

  const published = await context.writer.db
    .$extendTables<BackupTables>()
    .selectFrom('backup_sets')
    .select('sequence')
    .where('state', '=', 'published')
    .limit(1)
    .executeTakeFirst();

  const outcome: RestoreCheckOutcomeRead =
    latest?.state === 'requested'
      ? await readOutcome(context, fetchDirectory, latest.requestedAt)
      : { status: 'none' };

  const pick = pickRestoreCheckStep({
    latest:
      latest === null
        ? null
        : { requestedAt: latest.requestedAt, state: latest.state, finishedAt: latest.finishedAt },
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

    await writeRestoreCheckRecord(context, {
      format: 1,
      requestedAt: nowMs,
      state: 'requested',
      finishedAt: null,
      detail: null,
    });

    return { state: 'requested' };
  }

  const report =
    pick.step === 'fail'
      ? { state: 'failed' as const, detail: pick.detail }
      : await checkCopies(context, options, join(fetchDirectory, restoreCheckLayout.copies));

  await writeRestoreCheckRecord(context, {
    format: 1,
    requestedAt: latest?.requestedAt ?? nowMs,
    state: report.state,
    finishedAt: nowMs,
    detail: report.state === 'failed' ? report.detail : null,
  });

  await files.removeFile(directory);
  await files.removeFile(fetchDirectory);

  return report;
}

// A read that fails, or an outcome that answers another request, never leaves the check pending: a
// failed outcome records the failure and lets the pass remove the folder.
async function readOutcome(
  context: BackupContext,
  directory: string,
  requestedAt: number,
): Promise<RestoreCheckOutcomeRead> {
  const path = join(directory, restoreCheckLayout.outcome(requestedAt));
  const files = context.storage.files;

  const isAnswered = await files.probeFile(path);

  if (!isAnswered) {
    return { status: 'none' };
  }

  const text = await readOutcomeText(context, path);

  if (text === null) {
    return { status: 'failed', step: 'outcome' };
  }

  const parsed = parseBackupFile(text, restoreCheckOutcomeSchema);

  if ('refused' in parsed) {
    return { status: 'failed', step: 'outcome' };
  }

  if (parsed.value.requestedAt !== requestedAt) {
    return { status: 'none' };
  }

  return parsed.value.status === 'fetched'
    ? { status: 'fetched' }
    : { status: 'failed', step: parsed.value.step ?? 'unknown' };
}

async function readOutcomeText(context: BackupContext, path: string): Promise<string | null> {
  try {
    return await context.storage.files.readText(path);
  } catch {
    return null;
  }
}

// How many records with sealed text each check decrypts.
const sampleSize = 20;

async function checkCopies(
  context: BackupContext,
  options: RestoreCheckOptions,
  copies: string,
): Promise<Exclude<RestoreCheckReport, { readonly state: 'requested' }>> {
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
