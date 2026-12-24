import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import type { Repositories } from '../types.ts';
import { isInside } from '../utils/is-inside.ts';
import { resolveRealPath } from '../utils/resolve-real-path.ts';
import { copyPair } from './copy-pair.ts';

export interface FetchCommand {
  // Where the backup goes, as the operator typed it.
  readonly to: string;
  readonly dataSnapshotID: string | null;

  // The folder that nixie shares with the job, and the folder of nixie's files. Each is null when its
  // setting is unset.
  readonly backupDir: string | null;
  readonly filesDir: string | null;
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

  const refusal: FetchEnd = {
    kind: 'refused',
    reason: 'folder-exists',
    detail: `${folder} is there already; name a folder that doesn't exist yet`,
  };

  if (existsSync(folder)) {
    return refusal;
  }

  // The fetch writes to the path that the checks looked at.
  const realFolder = resolveRealPath(folder);
  const realPartial = `${realFolder}.partial`;

  if (command.backupDir !== null && isInside(realFolder, resolveRealPath(command.backupDir))) {
    return {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${folder} is in ${command.backupDir}, the folder that nixie shares with the backup job, and nixie removes old sets from there; name a folder outside it`,
    };
  }

  if (command.filesDir !== null && isInside(realFolder, resolveRealPath(command.filesDir))) {
    return {
      kind: 'refused',
      reason: 'folder-reserved',
      detail: `${folder} is in ${command.filesDir}, the files folder, which the backup job sends to storage whole, so the keys would go there beside the data; name a folder outside it`,
    };
  }

  await mkdir(dirname(realFolder), { recursive: true });

  // Making the folder claims it, so of two fetches at once, one refuses.
  const claimed = await toSettledResult(mkdir(realPartial, { mode: 0o700 }));

  if (claimed.status === 'rejected') {
    const reason: unknown = claimed.reason;

    if (!(reason instanceof Error && 'code' in reason && reason.code === 'EEXIST')) {
      throw reason;
    }

    return {
      kind: 'refused',
      reason: 'unfinished',
      detail: `${partial} is there already, from a fetch that is running or was cut short; delete it once none runs, then try again`,
    };
  }

  // Another fetch may have ended between the first look and the claim.
  if (existsSync(realFolder)) {
    await rm(realPartial, { recursive: true });

    return refusal;
  }

  const fetched = await copyPair(repositories, {
    folder: realPartial,
    dataSnapshotID: command.dataSnapshotID,
    files: 'copies',
  });

  if (fetched.kind === 'refused') {
    await rm(realPartial, { recursive: true });

    return fetched;
  }

  await rename(realPartial, realFolder);

  return { kind: 'fetched', folder, dataSnapshotID: fetched.dataSnapshotID };
}
