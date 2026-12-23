import { existsSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Repositories } from '../types.ts';
import { copyPair } from './copy-pair.ts';

export interface FetchCommand {
  // Where the backup goes, as the operator typed it.
  readonly to: string;
  readonly dataSnapshotID: string | null;
}

export type FetchEnd =
  | { readonly kind: 'fetched'; readonly folder: string; readonly dataSnapshotID: string }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Fetches a backup into a folder that nixie restore takes. The folder has its name only once it is
// whole.
export async function runFetch(
  repositories: Repositories,
  command: FetchCommand,
): Promise<FetchEnd> {
  const folder = resolve(command.to);
  const partial = `${folder}.partial`;

  if (existsSync(folder)) {
    return {
      kind: 'refused',
      reason: 'folder-exists',
      detail: `${folder} is there already; name a folder that doesn't exist yet`,
    };
  }

  if (existsSync(partial)) {
    return {
      kind: 'refused',
      reason: 'unfinished',
      detail: `${partial} is there already, from a fetch that is running or was cut short; delete it once none runs, then try again`,
    };
  }

  const fetched = await copyPair(repositories, {
    folder: partial,
    dataSnapshotID: command.dataSnapshotID,
    files: 'copies',
  });

  if (fetched.kind === 'refused') {
    return fetched;
  }

  await rename(partial, folder);

  return { kind: 'fetched', folder, dataSnapshotID: fetched.dataSnapshotID };
}
