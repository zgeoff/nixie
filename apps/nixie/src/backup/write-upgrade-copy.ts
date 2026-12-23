import { closeSync, fsyncSync, openSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { StoreCopyRequest } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { parseCopyName } from './parse-copy-name.ts';
import type { CopyName } from './parse-copy-name.ts';
import { readMarkedCopy } from './read-marked-copy.ts';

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
export async function writeUpgradeCopy(store: Store, request: UpgradeCopyRequest): Promise<void> {
  const lineID = await store.readLineID();
  const kept = await readMarkedCopy(request.dataPath, lineID);

  const folder = await (kept === null
    ? writeVersionCopy(store, request)
    : Promise.resolve(kept.folder));

  removeOtherCopies(request, folder);
}

async function writeVersionCopy(store: Store, request: UpgradeCopyRequest): Promise<string> {
  const ledger = await store.readMigrations([]);

  const folder = resolveFreeFolder(request.dataPath, ledger.ran);

  rmSync(`${folder}.partial`, { recursive: true, force: true });

  await request.writeCopy(store, {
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
  const same = readCopies(dataPath).filter((copy) => copy.ran === ran);
  const last = Math.max(0, ...same.map((copy) => copy.taken));

  return last === 0 ? first : `${first}-${String(last + 1)}`;
}

interface NamedCopy extends CopyName {
  readonly name: string;
}

// The whole copies beside the store, newest first: by how many migrations each holds, then the later
// of two that hold as many.
function readCopies(dataPath: string): readonly NamedCopy[] {
  return readdirSync(dirname(dataPath))
    .flatMap((name) => {
      const parsed = parseCopyName(basename(dataPath), name);

      return parsed === null ? [] : [{ name, ...parsed }];
    })
    .toSorted((left, right) => right.ran - left.ran || right.taken - left.taken);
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

const KEPT_COPIES = 3;

// The copy just taken stays even when copies of a higher version sit beside it, as they do after a
// restore of older data. Beside it stay the last 2 others of its own version, which hold other data,
// and the 2 of the highest versions among the rest. Only the copy just taken keeps its keys.
function removeOtherCopies(request: UpgradeCopyRequest, folder: string): void {
  const parent = dirname(request.dataPath);
  const copies = readCopies(request.dataPath);
  const ran = copies.find((copy) => join(parent, copy.name) === folder)?.ran;
  const others = copies.filter((copy) => join(parent, copy.name) !== folder);

  const kept = new Set([
    ...others.filter((copy) => copy.ran === ran).slice(0, KEPT_COPIES - 1),
    ...others.filter((copy) => copy.ran !== ran).slice(0, KEPT_COPIES - 1),
  ]);

  for (const copy of others) {
    const path = join(parent, copy.name);

    if (kept.has(copy)) {
      rmSync(join(path, request.apartFile), { force: true });
    } else {
      rmSync(path, { recursive: true, force: true });
    }
  }

  const prefix = `${basename(request.dataPath)}.schema-`;

  for (const name of readdirSync(parent)) {
    if (name.startsWith(prefix) && name.endsWith('.partial') && join(parent, name) !== folder) {
      rmSync(join(parent, name), { recursive: true, force: true });
    }
  }
}
