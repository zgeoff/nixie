import { resolve } from 'node:path';
import { resumeWarning } from '@heynixie/backup-set/resume-warning';
import type { BackupRestoreRequest, RestoredBackup } from '@heynixie/store-sqlite';

export interface RestoreCommand extends Omit<BackupRestoreRequest, 'warn'> {
  readonly print: (line: string) => void;

  // The first backup after a resume replaces the keys in storage. With backups off, none does.
  readonly sendsBackups: boolean;

  // The adapter's restore, which the command passes in.
  readonly restore: (request: BackupRestoreRequest) => Promise<RestoredBackup>;
}

// Restores a backup with nixie stopped, and prints what it warns of and how it ended. Returns the
// exit code.
export async function runRestore(command: RestoreCommand): Promise<number> {
  const { print, sendsBackups, restore, ...request } = command;

  const restored = await restore({ ...request, warn: print });

  if (restored.kind === 'refused') {
    print(`refused ${restored.reason}: ${restored.detail}`);

    return restored.reason === 'unconfirmed' ? 2 : 1;
  }

  const next = restored.isHeld
    ? 'nixie starts held, and runs its work again once you resume it'
    : 'the store is as it was before the upgrade, with no new hold';

  print(`restored ${command.dataPath} from ${resolve(command.from)}; ${next}`);

  if (restored.isHeld && sendsBackups) {
    print(resumeWarning.text);
  }

  return 0;
}
