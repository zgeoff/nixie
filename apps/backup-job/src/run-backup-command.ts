import { createLog, toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import type { Clock } from '@zgeoff/std';
import { runFetch } from './fetch/run-fetch.ts';
import { parseBackupArgs } from './parse-backup-args.ts';
import { openResticRepository } from './restic/open-restic-repository.ts';
import type { StartRestic } from './restic/types.ts';
import { runPublish } from './run-publish.ts';
import { readJobSettings } from './settings/read-job-settings.ts';
import type { JobSettings } from './settings/read-job-settings.ts';
import type { Repositories } from './types.ts';

export interface BackupCommandIO {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly clock: Pick<Clock, 'now'>;
  readonly print: (line: string) => void;
  readonly startRestic: StartRestic;
}

const usage =
  "usage: nixie-backup run | nixie-backup fetch --to <folder> [--data-snapshot <id>], with NIXIE_BACKUP_DATA_REPOSITORY, NIXIE_BACKUP_DATA_PASSWORD, NIXIE_BACKUP_KEY_REPOSITORY and NIXIE_BACKUP_KEY_PASSWORD set; run also needs NIXIE_BACKUP_DIR, and NIXIE_FILES_DIR when nixie keeps its files there, and fetch refuses a folder inside either; NIXIE_BACKUP_RESTIC names the restic program, and NIXIE_BACKUP_KEEP_HOURLY, _DAILY, _WEEKLY and _MONTHLY how many backups stay; the storage's own variables go to restic";

// Returns the process exit code: 0 done, 1 refused or failed, 2 a usage mistake.
export async function runBackupCommand(io: BackupCommandIO): Promise<number> {
  const args = parseBackupArgs(io.argv);

  if (args === null) {
    io.print(usage);

    return 2;
  }

  const read = readJobSettings(io.env);

  if (read.kind === 'refused') {
    for (const line of read.lines) {
      io.print(line);
    }

    return 1;
  }

  const log = createLog({
    write: (text) => {
      io.print(text.trimEnd());
    },
    clock: io.clock,
    level: 'info',
  });

  const repositories = openRepositories(read.settings, io.startRestic, args.command);

  try {
    return args.command === 'run'
      ? await runLoggedPublish(repositories, read.settings, log)
      : await runLoggedFetch(
          repositories,
          {
            to: args.to,
            dataSnapshotID: args.dataSnapshotID,
            backupDir: read.settings.backupDir,
            filesDir: read.settings.filesDir,
          },
          log,
        );
  } catch (error) {
    log('backup.failed', { ...toErrorFields(error) }, 'error');

    return 1;
  }
}

function openRepositories(
  settings: JobSettings,
  startRestic: StartRestic,
  command: 'run' | 'fetch',
): Repositories {
  const open = (label: 'data' | 'keys') =>
    openResticRepository({
      label,
      settings: settings[label],
      resticPath: settings.resticPath,
      storageEnv: settings.storageEnv,
      startRestic,
      access: command === 'run' ? 'writes' : 'reads',
    });

  return { data: open('data'), keys: open('keys') };
}

async function runLoggedPublish(
  repositories: Repositories,
  settings: JobSettings,
  log: Log,
): Promise<number> {
  const backupDir = settings.backupDir;

  if (backupDir === null) {
    log('backup.refused', { reason: 'no-setting', detail: 'set NIXIE_BACKUP_DIR' }, 'error');

    return 1;
  }

  const ended = await runPublish(repositories, {
    backupDir,
    filesDir: settings.filesDir,
    retention: settings.retention,
  });

  if (ended.kind === 'refused') {
    log('backup.refused', { reason: ended.reason, detail: ended.detail }, 'error');

    return 1;
  }

  if (ended.kind === 'locked') {
    log('backup.locked');

    return 0;
  }

  for (const receipt of ended.receipts) {
    if (receipt.outcome === 'published') {
      log('backup.published', { set: receipt.set, publish: receipt.publish });
    } else {
      log('backup.set_failed', { set: receipt.set, failure: receipt.failure }, 'error');
    }
  }

  if (ended.answer?.outcome === 'failed') {
    log('backup.check_failed', { failure: ended.answer.failure }, 'error');
  }

  if (ended.answer?.outcome === 'fetched') {
    log('backup.check_answered');
  }

  return ended.answer?.outcome === 'failed' ||
    ended.receipts.some((receipt) => receipt.outcome === 'failed')
    ? 1
    : 0;
}

async function runLoggedFetch(
  repositories: Repositories,
  command: Parameters<typeof runFetch>[1],
  log: Log,
): Promise<number> {
  const ended = await runFetch(repositories, command);

  if (ended.kind === 'refused') {
    log('backup.refused', { reason: ended.reason, detail: ended.detail }, 'error');

    return 1;
  }

  log('backup.fetched', { folder: ended.folder, dataSnapshotID: ended.dataSnapshotID });

  return 0;
}
