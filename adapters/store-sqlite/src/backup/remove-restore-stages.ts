import { lstatSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { COPY_FILES } from '../write-store-copy.ts';
import { RESTORE_FILES_MARK, RESTORE_STAGE_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';
import { formatStageIdentity } from './format-stage-identity.ts';
import { isInside } from './is-inside.ts';
import { probeOwnedStage } from './probe-owned-stage.ts';
import { resolveRealPath } from './resolve-real-path.ts';

const STAGE_FILES = new Set([
  RESTORE_FILES_MARK,
  ...[COPY_FILES.data, `${COPY_FILES.data}.partial`].flatMap((file) =>
    ['', '-journal', '-wal', '-shm'].map((suffix) => `${file}${suffix}`),
  ),
]);

// A killed restore can leave data and keys joined here. Call under the store's writer lock.
export function removeRestoreStages(
  storePath: string,
  protectedPaths: readonly (string | null)[],
): void {
  const parent = dirname(storePath);
  const prefix = `${basename(storePath)}${RESTORE_STAGE_PREFIX}`;

  const protectedRealPaths = protectedPaths
    .filter((path) => path !== null)
    .map((path) => resolveRealPath(path));

  for (const name of readdirSync(parent)) {
    const folder = join(parent, name);

    if (
      name.startsWith(prefix) &&
      !protectedRealPaths.some((path) => isInside(path, folder) || isInside(folder, path)) &&
      probeOwnedStage(folder, RESTORE_STAGE_MARK, STAGE_FILES)
    ) {
      const files = readOwnedFilesStage(folder, protectedRealPaths);

      if (files !== null) {
        for (const attachment of files.names) {
          rmSync(join(files.folder, attachment), { force: true });
        }

        rmdirSync(files.folder);
      }

      rmSync(folder, { recursive: true, force: true });
    }
  }
}

const filesMarkSchema = z.object({
  folder: z.string(),
  identity: z.string(),
  names: z.array(z.string()),
});

function readOwnedFilesStage(
  storeStage: string,
  protectedPaths: readonly string[],
): { readonly folder: string; readonly names: readonly string[] } | null {
  try {
    const text = readFileSync(join(storeStage, RESTORE_FILES_MARK), 'utf8');
    const mark = filesMarkSchema.parse(JSON.parse(text));
    const folder = mark.folder;
    const parent = dirname(folder);

    if (
      !isAbsolute(folder) ||
      !basename(folder).startsWith(RESTORE_STAGE_PREFIX) ||
      protectedPaths.some(
        (path) => isInside(path, folder) || (path !== parent && isInside(folder, path)),
      )
    ) {
      return null;
    }

    const identity = lstatSync(folder, { bigint: true, throwIfNoEntry: false });

    if (
      identity?.isDirectory() !== true ||
      realpathSync(folder) !== folder ||
      formatStageIdentity(identity, folder) !== mark.identity
    ) {
      return null;
    }

    const names = new Set(mark.names);

    const entries = readdirSync(folder, { withFileTypes: true });

    return entries.every((entry) => entry.isFile() && names.has(entry.name))
      ? { folder, names: entries.map((entry) => entry.name) }
      : null;
  } catch {
    return null;
  }
}
