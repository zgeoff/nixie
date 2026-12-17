import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';

export interface JourneyStore {
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

// Installs a fresh store in folder, with a new root key, as nixie install does at the clock's time.
export async function writeFreshJourneyStore(folder: string, clock: Clock): Promise<JourneyStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  await chmod(rootKeyPath, 0o600);

  const installed = await installNixieHost(
    { dataPath, rootKeyPath, zone: 'UTC' },
    { clock, ids: systemIDs, onCommitHookError: throwCommitHookError },
  );

  invariant(
    installed.kind === 'installed',
    `the install was refused: ${JSON.stringify(installed)}`,
  );

  return { dataPath, rootKeyPath };
}

function throwCommitHookError(error: unknown): never {
  throw error;
}
