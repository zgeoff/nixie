import { resolve } from 'node:path';
import type { BackupRestoreRequest, RestoredBackup } from '@heynixie/store-sqlite';

export interface RestoreCommand extends Omit<BackupRestoreRequest, 'warn'> {
  readonly print: (line: string) => void;

  // The adapter's restore, which the command passes in.
  readonly restore: (request: BackupRestoreRequest) => Promise<RestoredBackup>;
}

// Restores a backup with nixie stopped, and prints what it warns of and how it ended. Returns the
// exit code.
export async function runRestore(command: RestoreCommand): Promise<number> {
  const { print, restore, ...request } = command;

  const restored = await restore({ ...request, warn: print });

  if (restored.kind === 'refused') {
    print(`refused ${restored.reason}: ${restored.detail}`);

    return restored.reason === 'unconfirmed' ? 2 : 1;
  }

  print(
    `restored ${command.dataPath} from ${resolve(command.from)}; nixie starts held, and runs its work again once you resume it`,
  );

  return 0;
}
