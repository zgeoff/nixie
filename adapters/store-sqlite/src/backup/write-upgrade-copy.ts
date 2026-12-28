import { closeSync, fsyncSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { UpgradeRefusal } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { COPY_FILES, writeStoreCopy } from '../write-store-copy.ts';
import { clearCopyRoom } from './clear-copy-room.ts';
import { readMarkedCopy } from './read-marked-copy.ts';
import { readUpgradeCopies } from './read-upgrade-copies.ts';
import { removePartialCopies } from './remove-partial-copies.ts';
import { removeUpgradeCopy } from './remove-upgrade-copy.ts';
import type { UpgradeCopyRequest } from './types.ts';

// Copies the store beside it, named for its schema version, with its keys in a file apart, and keeps
// one earlier copy. Until an upgrade starts well, each start reuses the copy it took. It refuses, with
// the store and every copy as they were, when the volume has no room for the upgrade.
export async function writeUpgradeCopy(
  store: Store,
  request: UpgradeCopyRequest,
): Promise<UpgradeRefusal | null> {
  const lineID = await store.readLineID();
  const kept = await readMarkedCopy(request.dataPath, lineID);

  if (kept !== null) {
    removeOtherCopies(request, kept.folder);

    return null;
  }

  const refusal = await clearCopyRoom(store, request);

  if (refusal !== null) {
    return refusal;
  }

  const folder = await writeVersionCopy(store, request);

  removeOtherCopies(request, folder);

  return null;
}

// The copy just taken stays, even beside one of a higher version, and so does the newest of the
// others, for the way back past one more upgrade. Only the copy just taken keeps its keys.
function removeOtherCopies(request: UpgradeCopyRequest, folder: string): void {
  const [newest, ...rest] = readUpgradeCopies(request.dataPath).filter(
    (copy) => copy.name !== basename(folder),
  );

  if (newest !== undefined) {
    rmSync(join(dirname(request.dataPath), newest.name, COPY_FILES.apart), { force: true });
  }

  for (const copy of rest) {
    removeUpgradeCopy(request, copy, 'older');
  }

  removePartialCopies(request.dataPath);
}

async function writeVersionCopy(store: Store, request: UpgradeCopyRequest): Promise<string> {
  const ledger = await store.readMigrations([]);

  const folder = resolveFreeFolder(request.dataPath, ledger.ran);

  rmSync(`${folder}.partial`, { recursive: true, force: true });

  await writeStoreCopy(store, {
    folder,
    copyID: request.ids.uuid(),
    takenAtMs: request.clock.now(),
    apart: KEY_TABLES,
    seqFrom: LOG_SEQ,
    lineID: request.ids.uuid(),
  });

  // The copy gives a store with no line yet its first one, so the line is read after it.
  const lineID = await store.readLineID();

  invariant(lineID !== null, 'a copy gives the store a line of history');

  // Nothing has changed the store yet, so a kill before the mark is on disk only takes the same
  // copy again.
  writeMark(
    `${request.dataPath}.upgrading`,
    JSON.stringify({ version: 1, folder: basename(folder), lineID }),
  );

  return folder;
}

// A restore of older data, or an upgrade that only rebuilt a projection, brings a count of
// migrations that an earlier copy may already name. That copy holds other data, so the new one takes
// the number after the last of them.
function resolveFreeFolder(dataPath: string, ran: number): string {
  const first = `${dataPath}.schema-${String(ran)}`;
  const same = readUpgradeCopies(dataPath).filter((copy) => copy.ran === ran);
  const last = Math.max(0, ...same.map((copy) => copy.taken));

  return last === 0 ? first : `${first}-${String(last + 1)}`;
}

// On disk, with the folder that names it, before the first migration runs.
function writeMark(path: string, text: string): void {
  writeFileSync(path, text);

  for (const [target, flags] of [
    [path, 'r'],
    [dirname(path), 'r'],
  ] as const) {
    const file = openSync(target, flags);

    fsyncSync(file);
    closeSync(file);
  }
}
