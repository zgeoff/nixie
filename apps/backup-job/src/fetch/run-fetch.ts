import { chmod, mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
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

// Where a fetch into an empty folder gathers the backup, inside that folder.
const INNER_PARTIAL = 'fetch.partial';

// Fetches a backup into a folder that nixie restore takes. The folder is new or empty, and nixie
// restore takes it only once it is whole.
export async function runFetch(
  repositories: Repositories,
  command: FetchCommand,
): Promise<FetchEnd> {
  const folder = resolve(command.to);

  const names = await readFolderNames(folder);

  // An empty folder can be a mounted disk, which nothing can rename or replace, so the fetch works
  // inside it. A new folder comes whole, from a folder beside it.
  const isNew = names === null;
  const toPartial = (path: string) => (isNew ? `${path}.partial` : join(path, INNER_PARTIAL));
  const partial = toPartial(folder);

  const refusal: FetchEnd = {
    kind: 'refused',
    reason: 'folder-exists',
    detail: `${folder} is a file or holds something already; name an empty folder, or one that doesn't exist yet`,
  };

  const unfinished: FetchEnd = {
    kind: 'refused',
    reason: 'unfinished',
    detail: isNew
      ? `${partial} is there already, from a fetch that is running or was cut short; delete it once none runs, then try again`
      : `${folder} holds ${INNER_PARTIAL}, from a fetch that is running or was cut short; once none runs, delete what that fetch left there, then try again`,
  };

  if (names?.includes(INNER_PARTIAL) === true) {
    return unfinished;
  }

  if (names !== null && names.length > 0) {
    return refusal;
  }

  // The fetch writes to the path that the checks looked at.
  const realFolder = resolveRealPath(folder);
  const realPartial = toPartial(realFolder);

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

    return unfinished;
  }

  const probeIsTaken = async () => {
    const namesNow = await readFolderNames(realFolder);

    return isNew ? namesNow !== null : namesNow?.some((name) => name !== INNER_PARTIAL) === true;
  };

  // Another fetch may have ended between the first look and the claim.
  const isTakenFirst = await probeIsTaken();

  if (isTakenFirst) {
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

  // The move would replace a file that came during the copies.
  const isTakenSince = await probeIsTaken();

  if (isTakenSince) {
    await rm(realPartial, { recursive: true });

    return refusal;
  }

  await (isNew ? rename(realPartial, realFolder) : moveOut(realPartial, realFolder));

  return { kind: 'fetched', folder, dataSnapshotID: fetched.dataSnapshotID };
}

// The names in the folder, or null when nothing is there. A file counts as a folder that holds itself.
async function readFolderNames(folder: string): Promise<readonly string[] | null> {
  const read = await toSettledResult(readdir(folder));

  if (read.status === 'fulfilled') {
    return read.value;
  }

  const reason: unknown = read.reason;
  const code = reason instanceof Error && 'code' in reason ? reason.code : null;

  if (code === 'ENOENT') {
    return null;
  }

  if (code === 'ENOTDIR') {
    return [basename(folder)];
  }

  throw reason;
}

// The data goes last, because nixie restore takes no folder without it. So a move that was cut short
// leaves no backup that looks whole. Others may open the folder, and what is in it holds the keys, so
// only this user may read each part.
async function moveOut(partial: string, folder: string): Promise<void> {
  const entries = await readdir(partial, { withFileTypes: true });

  const dataLast = [
    ...entries.filter((entry) => entry.name !== SET_FILES.data),
    ...entries.filter((entry) => entry.name === SET_FILES.data),
  ];

  for (const entry of dataLast) {
    const path = join(partial, entry.name);
    const mode = entry.isDirectory() ? 0o700 : 0o600;

    await chmod(path, mode);
    await rename(path, join(folder, entry.name));
  }

  await rmdir(partial);
}
