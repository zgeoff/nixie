import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { StoreCopyRequest } from '@heynixie/store-sqlite';

export interface UpgradeCopyRequest {
  readonly dataPath: string;
  readonly clock: Clock;
  readonly ids: IDSource;

  // The adapter's copy and the name of the file it keeps the keys in, which start passes in.
  readonly writeCopy: (store: Store, request: StoreCopyRequest) => Promise<void>;
  readonly apartFile: string;
}

// Copies the store beside it, named for its schema version, with its keys in a file apart, and keeps
// the 3 of the highest versions. Until an upgrade starts well, each start reuses the copy it took.
// Returns the step that ends the upgrade, which takes the keys out of the copy.
export async function writeUpgradeCopy(
  store: Store,
  request: UpgradeCopyRequest,
): Promise<() => Promise<void>> {
  const mark = `${request.dataPath}.upgrading`;
  const kept = readMarkedCopy(mark);
  const folder = kept === null ? await writeVersionCopy(store, request, mark) : kept;

  removeOtherCopies(request, folder);

  // The mark goes first: a kill between the two leaves keys in the copy, which the next upgrade
  // removes, and never a copy without keys that a failed upgrade still needs.
  return () => {
    rmSync(mark, { force: true });
    rmSync(join(folder, request.apartFile), { force: true });

    return Promise.resolve();
  };
}

// The copy an upgrade that has not yet started well took, when it is still whole.
function readMarkedCopy(mark: string): string | null {
  if (!existsSync(mark)) {
    return null;
  }

  const folder = join(dirname(mark), readFileSync(mark, 'utf8'));

  return existsSync(folder) ? folder : null;
}

async function writeVersionCopy(
  store: Store,
  request: UpgradeCopyRequest,
  mark: string,
): Promise<string> {
  const version = await store.readSchemaVersion();

  const folder = `${request.dataPath}.schema-${String(version)}`;

  rmSync(folder, { recursive: true, force: true });
  rmSync(`${folder}.partial`, { recursive: true, force: true });

  await request.writeCopy(store, {
    folder,
    copyID: request.ids.uuid(),
    takenAtMs: request.clock.now(),
    apart: KEY_TABLES,
    seqFrom: LOG_SEQ,
    lineID: request.ids.uuid(),
  });

  // Nothing has changed the store yet, so a kill before the mark is on disk only takes the same
  // copy again.
  writeMark(mark, basename(folder));

  return folder;
}

// On disk, with the folder that names it, before the first migration runs.
function writeMark(path: string, folderName: string): void {
  writeFileSync(path, folderName);

  for (const [target, flags] of [
    [path, 'r'],
    [dirname(path), 'r'],
  ] as const) {
    const file = openSync(target, flags);

    fsyncSync(file);
    closeSync(file);
  }
}

const KEPT_COPIES = 3;

// The copy just taken stays even when copies of a higher version sit beside it, as they do after a
// restore of older data. Of the others, the ones of the highest versions stay, without their keys.
function removeOtherCopies(request: UpgradeCopyRequest, folder: string): void {
  const parent = dirname(request.dataPath);
  const prefix = `${basename(request.dataPath)}.schema-`;

  const others = readdirSync(parent)
    .filter((name) => name.startsWith(prefix) && join(parent, name) !== folder)
    .map((name) => ({ name, version: Number(name.slice(prefix.length)) }))
    .filter((copy) => Number.isInteger(copy.version))
    .toSorted((left, right) => right.version - left.version);

  for (const [index, copy] of others.entries()) {
    const path = join(parent, copy.name);

    if (index < KEPT_COPIES - 1) {
      rmSync(join(path, request.apartFile), { force: true });
    } else {
      rmSync(path, { recursive: true, force: true });
    }
  }

  for (const name of readdirSync(parent)) {
    if (name.startsWith(prefix) && name.endsWith('.partial') && join(parent, name) !== folder) {
      rmSync(join(parent, name), { recursive: true, force: true });
    }
  }
}
