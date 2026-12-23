import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FETCH_FILES,
  SET_FILES,
  SHARED_FILES,
  formatSetName,
  parseFetchAnswer,
  parseFetchRequest,
  parseFloor,
  parseManifest,
  parseSetName,
} from '@heynixie/backup-set';
import type { BackupStaging, Fetched, Manifest, StagedSet } from '@heynixie/backup-set';
import { readOptionalText } from '@zgeoff/std';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { writeTextFlushed } from '../files-folder/write-text-flushed.ts';
import { measureCopy } from './measure-copy.ts';
import { removeSetFolder } from './remove-set-folder.ts';

export interface FolderStagingOptions {
  // The folder nixie shares with the backup job. nixie makes it when it isn't there.
  readonly folder: string;
}

// The sets that wait for the backup job, in a folder of this machine's disk.
export function createFolderStaging(options: FolderStagingOptions): BackupStaging {
  const shared = options.folder;
  const floorPath = join(shared, SHARED_FILES.floor);
  const requestFolder = join(shared, SHARED_FILES.fetchRequest);
  const requestPath = join(requestFolder, FETCH_FILES.request);
  const fetchedFolder = join(shared, SHARED_FILES.fetched);

  return {
    listSets: async () => {
      const names = await readNames(shared);

      const sets = await Promise.all(
        names.flatMap((name) => {
          const set = parseSetName(name);

          return set === null ? [] : [readSet(join(shared, name), set)];
        }),
      );

      return sets.toSorted((left, right) => left.set - right.set);
    },
    writeSet: async (set, write) => {
      await createFolderFlushed(shared, writeFolderFlushed);
      await removeCutCopies(shared);

      const folder = join(shared, formatSetName(set));

      try {
        const facts = await write(folder);

        const copies = await Promise.all(
          [SET_FILES.data, SET_FILES.keys].map((name) => measureCopy(folder, name)),
        );

        const manifest: Manifest = { ...facts, copies };

        await writeTextFlushed(join(folder, SET_FILES.manifest), JSON.stringify(manifest));
        await writeFolderFlushed(shared);
      } catch (error) {
        await rm(folder, { recursive: true, force: true });
        await removeCutCopies(shared);

        throw error;
      }

      await writeTextFlushed(join(folder, SET_FILES.complete), '');
    },
    removeSet: async (set) => {
      const locked = await withFileLock(join(shared, SHARED_FILES.lock), () =>
        removeSetFolder(join(shared, formatSetName(set))),
      );

      return locked.kind === 'ran' ? 'removed' : 'job-running';
    },
    readFloor: async () => {
      const text = await readOptionalText(floorPath);

      if (text === undefined) {
        return 0;
      }

      const floor = parseFloor(text);

      if (floor === null) {
        throw new Error(`${SHARED_FILES.floor} in the backup folder is damaged`);
      }

      return floor;
    },
    writeFloor: async (set) => {
      await createFolderFlushed(shared, writeFolderFlushed);
      await writeTextFlushed(floorPath, JSON.stringify({ format: 1, set }));
    },
    askForFetch: async (atMs) => {
      await mkdir(requestFolder, { recursive: true, mode: 0o700 });
      await writeTextFlushed(requestPath, JSON.stringify({ format: 1, askedAtMs: atMs }));
    },
    readAskedFetch: async () => {
      const text = await readOptionalText(requestPath);

      return text === undefined ? null : parseFetchRequest(text);
    },
    readFetched: async (atMs) => {
      const text = await readOptionalText(join(fetchedFolder, FETCH_FILES.answer));

      return text === undefined
        ? null
        : pickFetched(text, atMs, join(fetchedFolder, FETCH_FILES.pair));
    },
    clearFetch: async () => {
      // The request goes first, so the job never answers it again into a folder that is going.
      await rm(requestFolder, { recursive: true, force: true });
      await rm(fetchedFolder, { recursive: true, force: true });
    },
  };
}

async function readNames(folder: string): Promise<readonly string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }

    throw error;
  }
}

async function readSet(folder: string, set: number): Promise<StagedSet> {
  const [marker, manifest, receipt] = await Promise.all([
    readOptionalText(join(folder, SET_FILES.complete)),
    readOptionalText(join(folder, SET_FILES.manifest)),
    readOptionalText(join(folder, SET_FILES.receipt)),
  ]);

  return {
    set,
    manifest: marker === undefined || manifest === undefined ? null : parseManifest(manifest),
    receipt: receipt ?? null,
  };
}

const PARTIAL_SET = /^\d{12}\.partial$/u;

// A copy that a stopped nixie was writing holds a whole store, and nothing else would remove it.
async function removeCutCopies(shared: string): Promise<void> {
  const names = await readNames(shared);

  for (const name of names.filter((entry) => PARTIAL_SET.test(entry))) {
    await rm(join(shared, name), { recursive: true, force: true });
  }
}

// An answer to an earlier request, which nixie stopped waiting for, is no answer.
function pickFetched(text: string, atMs: number, folder: string): Fetched | null {
  const answer = parseFetchAnswer(text);

  if (answer === null) {
    return { kind: 'failed', failure: "the backup job's answer can't be read" };
  }

  if (answer.askedAtMs !== atMs) {
    return null;
  }

  return answer.outcome === 'fetched'
    ? { kind: 'pair', folder, fileNames: answer.fileNames }
    : { kind: 'failed', failure: answer.failure };
}
