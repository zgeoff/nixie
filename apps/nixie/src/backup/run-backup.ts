import { resolve } from 'node:path';
import { formatMissingFile } from '@heynixie/contract/host';
import type { BackupAnswer } from '@heynixie/contract/host';
import type { RequestedBackup } from '@heynixie/local-server';
import type { BackupRequest, OpenStore, checkDataFile, writeBackup } from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';

export interface BackupCommand extends Omit<BackupRequest, 'folder'> {
  // The folder the operator named, which may be relative to where the command runs.
  readonly to: string;
  readonly socketPath: string;
  readonly print: (line: string) => void;

  // Asks the nixie that runs beside the socket to back itself up into the folder.
  readonly requestBackup: (folder: string, deadlineMs: number) => Promise<RequestedBackup>;

  // How long a running nixie that answered its ping gets to finish the backup.
  readonly hostDeadlineMs: number;

  // The adapter's check of the data file, its open and its backup, for a nixie that isn't running.
  readonly checkFile: typeof checkDataFile;
  readonly openStore: (path: string) => Promise<OpenStore>;
  readonly writeBackup: typeof writeBackup;
}

// Backs up the store of a running nixie through its host, which holds the store, or opens the store
// itself when no nixie answers. Returns the exit code.
export async function runBackup(command: BackupCommand): Promise<number> {
  const folder = resolve(command.to);

  const requested = await command.requestBackup(folder, command.hostDeadlineMs);

  if (requested.kind === 'failed') {
    command.print(
      `refused failed: nixie answered ${requested.detail}; this command changed nothing. Read nixie's log for the cause, then run nixie backup again`,
    );

    return 1;
  }

  if (requested.kind === 'unfinished') {
    command.print(
      `refused unfinished: the nixie running at ${command.socketPath} took the backup on, but did not finish it within ${formatDeadline(command.hostDeadlineMs)}; this command changed nothing, and ${folder} is a backup only once it exists. Look for it later, or stop nixie and run nixie backup again into a new folder`,
    );

    return 1;
  }

  const written =
    requested.kind === 'not-running' ? await writeStoppedBackup(command, folder) : requested;

  if (written.kind === 'refused') {
    command.print(`refused ${written.reason}: ${written.detail}`);

    return 1;
  }

  command.print(
    `backed up ${command.dataPath} into ${folder}; the copy took ${String(written.copyMs)} ms`,
  );

  const files = written.files;

  if (files.missing.length > 0) {
    command.print(
      `warning: this backup is not whole: it lacks ${String(files.missing.length)} of the ${String(files.kept)} files that nixie keeps, because the folder that NIXIE_FILES_DIR names has no complete copy of them; copy them back from the files folder of an older backup, then back up again`,
    );

    for (const file of files.missing) {
      command.print(`missing ${formatMissingFile(file)}`);
    }
  }

  command.print(
    'the backup holds no root key, and opens only with the one nixie reads now: keep a copy of the root key file somewhere safe, apart from the backup',
  );

  return 0;
}

const MINUTE_MS = 60_000;

function formatDeadline(deadlineMs: number): string {
  return deadlineMs >= MINUTE_MS
    ? `${String(Math.ceil(deadlineMs / MINUTE_MS))} minutes`
    : `${String(Math.ceil(deadlineMs / 1000))} s`;
}

type StoppedBackup =
  | BackupAnswer
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

async function writeStoppedBackup(command: BackupCommand, folder: string): Promise<StoppedBackup> {
  const issue = command.checkFile(command.dataPath);

  if (issue !== null) {
    return { kind: 'refused', ...issue };
  }

  const opened = await command.openStore(command.dataPath);

  if (opened.kind === 'refused') {
    return opened;
  }

  if (opened.kind === 'opened') {
    try {
      return await command.writeBackup(opened.store, { ...command, folder });
    } finally {
      await opened.store.close();
    }
  }

  const detail = match(opened)
    .with({ kind: 'locked' }, () => formatLock(command))
    .with(
      { kind: 'hard-linked' },
      () =>
        `${command.dataPath} has a second hard link; remove the other link, so only the store's own path names the file, then try again`,
    )
    .with(
      { kind: 'unreadable' },
      (unreadable) =>
        `${command.dataPath}: ${unreadable.reason}; check that this user can read the store, then try again`,
    )
    .exhaustive();

  return { kind: 'refused', reason: `store-${opened.kind}`, detail };
}

function formatLock(command: BackupCommand): string {
  return `${command.dataPath} is locked by a nixie that did not answer at ${command.socketPath}, by a restore, or by another program, such as a database tool; try again once it has ended`;
}
