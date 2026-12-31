import { resolve } from 'node:path';
import { formatMissingFile } from '@heynixie/contract/host';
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

  const files = restored.files;

  if (files.missing.length > 0) {
    print(
      `warning: the restored store lacks ${String(files.missing.length)} of the ${String(files.kept)} files that nixie keeps, because neither the backup nor the folder that NIXIE_FILES_DIR names has a complete copy of them; copy them into that folder from the files folder of another backup`,
    );

    for (const file of files.missing) {
      print(`missing ${formatMissingFile(file)}`);
    }
  }

  return 0;
}
