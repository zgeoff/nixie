import { createLog, toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { readSnapshotLines } from './fetch/read-snapshot-lines.ts';
import { runFetch } from './fetch/run-fetch.ts';
import { parseBackupArgs } from './parse-backup-args.ts';
import type { BackupArgs } from './parse-backup-args.ts';
import { openResticRepository } from './restic/open-restic-repository.ts';
import type { StartRestic } from './restic/types.ts';
import { runLoop } from './run-loop.ts';
import { runPublish } from './run-publish.ts';
import { readJobSettings } from './settings/read-job-settings.ts';
import type { JobSettings } from './settings/read-job-settings.ts';
import type { Repositories } from './types.ts';

export interface BackupCommandIO {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly clock: Pick<Clock, 'now' | 'sleep'>;

  // Listens for whoever stops the job from then on. Only the loop calls it, so a stop ends every other
  // command at once.
  readonly openStop: () => AbortSignal;
  readonly print: (line: string) => void;
  readonly startRestic: StartRestic;
}

const usage =
  "usage: nixie-backup run | nixie-backup loop | nixie-backup snapshots | nixie-backup fetch --to <folder> [--data-snapshot <id>], with NIXIE_BACKUP_DATA_REPOSITORY, NIXIE_BACKUP_DATA_PASSWORD, NIXIE_BACKUP_KEY_REPOSITORY and NIXIE_BACKUP_KEY_PASSWORD set; run and loop also need NIXIE_BACKUP_DIR. Set NIXIE_FILES_DIR when nixie keeps files there so older sets can use it and fetch can refuse a destination inside either folder. NIXIE_BACKUP_RESTIC names the restic program, and NIXIE_BACKUP_KEEP_HOURLY, _DAILY, _WEEKLY and _MONTHLY how many backups stay; NIXIE_BACKUP_POLL_SECONDS is how long the loop waits; the storage's own variables go to restic";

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

  for (const unknown of read.unknownKeys) {
    log('config.unknown_key', { ...unknown }, 'warn');
  }

  const open = () => openRepositories(read.settings, io.startRestic, args.command);

  try {
    return await match(args)
      .with({ command: 'run' }, () => runLoggedPublish(open(), read.settings, log))
      .with({ command: 'loop' }, () => runPublishLoop(read.settings, io, log))
      .with({ command: 'snapshots' }, () => writeSnapshotLines(open(), io))
      .with({ command: 'fetch' }, (fetch) =>
        runLoggedFetch(
          open(),
          {
            to: fetch.to,
            dataSnapshotID: fetch.dataSnapshotID,
            backupDir: read.settings.backupDir,
            filesDir: read.settings.filesDir,
          },
          log,
        ),
      )
      .exhaustive();
  } catch (error) {
    log('backup.failed', { ...toErrorFields(error) }, 'error');

    return 1;
  }
}

function openRepositories(
  settings: JobSettings,
  startRestic: StartRestic,
  command: BackupArgs['command'],
): Repositories {
  const access = match(command)
    .with('run', 'loop', () => 'writes' as const)
    .with('snapshots', 'fetch', () => 'reads' as const)
    .exhaustive();

  const open = (label: 'data' | 'keys') =>
    openResticRepository({
      label,
      settings: settings[label],
      resticPath: settings.resticPath,
      storageEnv: settings.storageEnv,
      startRestic,
      access,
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

async function runPublishLoop(
  settings: JobSettings,
  io: Pick<BackupCommandIO, 'clock' | 'openStop' | 'startRestic'>,
  log: Log,
): Promise<number> {
  // No later pass can find the setting, so the loop never starts.
  if (settings.backupDir === null) {
    log('backup.refused', { reason: 'no-setting', detail: 'set NIXIE_BACKUP_DIR' }, 'error');

    return 1;
  }

  const stop = io.openStop();

  // A terminal or a service manager can stop restic along with the job. Storage refused nothing then,
  // so the set gets no receipt and waits for the next start.
  const startStoppable: StartRestic = async (call) => {
    const ended = await io.startRestic(call);

    if (stop.aborted && ended.exitCode !== 0) {
      throw new Error('the job was told to stop while restic ran');
    }

    return ended;
  };

  const repositories = openRepositories(settings, startStoppable, 'loop');

  await runLoop(() => runLoggedPublish(repositories, settings, log), {
    everyMs: settings.pollMs,
    clock: io.clock,
    stop,
    log,
  });

  return 0;
}

async function writeSnapshotLines(
  repositories: Repositories,
  io: Pick<BackupCommandIO, 'print'>,
): Promise<number> {
  const lines = await readSnapshotLines(repositories);

  for (const line of lines) {
    io.print(line);
  }

  return 0;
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
