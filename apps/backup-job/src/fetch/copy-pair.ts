import { mkdir, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { SET_FILES, parseSetName } from '@heynixie/backup-set';
import { toSettledResult } from '@zgeoff/std';
import type { Repositories } from '../types.ts';
import { pickPair } from './pick-pair.ts';
import type { MarkedSnapshot, PairRefusal } from './pick-pair.ts';

export interface FetchRequest {
  // A folder that doesn't exist yet.
  readonly folder: string;

  // Older data to take, by the whole ID of its snapshot. Null takes the newest.
  readonly dataSnapshotID: string | null;

  // Whether the files come too, or only their names.
  readonly files: 'copies' | 'names';
}

export type FetchedPair =
  | {
      readonly kind: 'fetched';
      readonly dataSnapshotID: string;

      // Empty when the files came too.
      readonly fileNames: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: PairRefusal | 'keys-replaced' | 'unknown-paths';
      readonly detail: string;
    };

// Retention can rotate the selected pair during a fetch.
const MAX_PICKS = 3;

// Copies the keys and the data they fit into the folder, as nixie's own backup command writes one.
// It takes no lock, so read access to storage is enough. A failure leaves what it wrote.
export async function copyPair(
  repositories: Repositories,
  request: FetchRequest,
): Promise<FetchedPair> {
  for (let pick = 0; pick < MAX_PICKS; pick += 1) {
    const [keySnapshots, dataSnapshots] = await Promise.all([
      repositories.keys.listSnapshots(),
      repositories.data.listSnapshots(),
    ]);

    const picked = pickPair(keySnapshots, dataSnapshots, request.dataSnapshotID);

    if (picked.kind === 'refused') {
      return picked;
    }

    const places = pickPlaces(picked.data.paths);

    if (places === null) {
      return {
        kind: 'refused',
        reason: 'unknown-paths',
        detail: `data snapshot ${picked.data.snapshotID} holds no ${SET_FILES.data}`,
      };
    }

    const copied = await toSettledResult(copySnapshots(repositories, picked, places, request));

    const [keys, data] = await Promise.all([
      repositories.keys.listSnapshots(),
      repositories.data.listSnapshots(),
    ]);

    const current = pickPair(keys, data, request.dataSnapshotID);

    if (
      current.kind !== 'picked' ||
      current.keys.snapshotID !== picked.keys.snapshotID ||
      current.data.snapshotID !== picked.data.snapshotID
    ) {
      continue;
    }

    if (copied.status === 'rejected') {
      throw copied.reason;
    }

    return {
      kind: 'fetched',
      dataSnapshotID: picked.data.snapshotID,
      fileNames: copied.value,
    };
  }

  return {
    kind: 'refused',
    reason: 'keys-replaced',
    detail: 'the selected backup changed during each try; try again',
  };
}

interface Places {
  // The folder of the snapshot that holds the store's copy.
  readonly dataFolder: string;

  // The folder of nixie's files, or null for a snapshot taken without one.
  readonly filesFolder: string | null;
}

function pickPlaces(paths: readonly string[]): Places | null {
  const dataPath = paths.find((path) => isDataPath(path));

  return dataPath === undefined
    ? null
    : {
        dataFolder: dirname(dataPath),
        filesFolder: paths.find((path) => !isDataPath(path)) ?? null,
      };
}

function isDataPath(path: string): boolean {
  return basename(path) === SET_FILES.data && parseSetName(basename(dirname(path))) !== null;
}

interface MarkedPair {
  readonly keys: MarkedSnapshot;
  readonly data: MarkedSnapshot;
}

// Where nixie restore looks for the files.
const FILES_FOLDER = 'files';

// Resolves to the names of the files, when the request asks for names alone.
async function copySnapshots(
  repositories: Repositories,
  pair: MarkedPair,
  places: Places,
  request: FetchRequest,
): Promise<readonly string[]> {
  const folder = request.folder;
  const dataID = pair.data.snapshotID;
  const filesFolder = places.filesFolder;

  await mkdir(folder, { recursive: true, mode: 0o700 });

  // Emptied and never removed, because the folder being there keeps a second fetch out.
  const cut = await readdir(folder);

  await Promise.all(cut.map((name) => rm(join(folder, name), { recursive: true, force: true })));

  // Each command to storage derives the repository's key again, so they go side by side. All of them
  // end before a failure throws, so none still writes into the folder that the next try empties.
  const steps = await Promise.allSettled([
    request.files === 'names' && filesFolder !== null
      ? repositories.data.listFileNames(dataID, filesFolder)
      : [],
    request.files === 'copies' && filesFolder !== null
      ? repositories.data.restore(dataID, filesFolder, join(folder, FILES_FOLDER))
      : null,

    // A staged files folder sits beside the database. Only the files step may restore it.
    repositories.data.restore(dataID, places.dataFolder, folder, SET_FILES.data),
    repositories.keys.restore(pair.keys.snapshotID, '/', folder),
  ]);

  const failed = steps.find((step) => step.status === 'rejected');

  if (failed !== undefined) {
    throw failed.reason;
  }

  const [names] = steps;

  return names.status === 'fulfilled' ? names.value : [];
}
