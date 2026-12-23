import { existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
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

  const refusal: FetchEnd = {
    kind: 'refused',
    reason: 'folder-exists',
    detail: `${folder} is there already; name a folder that doesn't exist yet`,
  };

  if (existsSync(folder)) {
    return refusal;
  }

  await mkdir(dirname(folder), { recursive: true });

  // Making the folder claims it, so of two fetches at once, one refuses.
  const claimed = await toSettledResult(mkdir(partial, { mode: 0o700 }));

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
  if (existsSync(folder)) {
    await rm(partial, { recursive: true });

    return refusal;
  }

  const fetched = await copyPair(repositories, {
    folder: partial,
    dataSnapshotID: command.dataSnapshotID,
    files: 'copies',
  });

  if (fetched.kind === 'refused') {
    await rm(partial, { recursive: true });

    return fetched;
  }

  await rename(partial, folder);

  return { kind: 'fetched', folder, dataSnapshotID: fetched.dataSnapshotID };
}
