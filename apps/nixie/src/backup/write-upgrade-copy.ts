import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { KEY_TABLES, LOG_SEQ } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import type { StoreCopyRequest } from '@heynixie/store-sqlite';
import { readOptionalText } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';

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
  const mark = `${request.dataPath}.upgrading`;

  const lineID = await store.readLineID();
  const kept = await readMarkedCopy(mark, lineID);

  const folder = await (kept === null
    ? writeVersionCopy(store, request, mark)
    : Promise.resolve(kept));

  removeOtherCopies(request, folder);
}

// The mark names the copy and the line of history of the store it copied. A restore starts a new
// line, so a mark that a killed restore left names a copy of another store.
const markSchema = z.strictObject({
  version: z.literal(1),
  folder: z.string(),
  lineID: z.string(),
});

// The copy an upgrade of this store that has not yet started well took, when it is still whole.
async function readMarkedCopy(mark: string, lineID: string | null): Promise<string | null> {
  const text = await readOptionalText(mark);

  if (text === undefined || lineID === null) {
    return null;
  }

  const parsed = markSchema.safeParse(parseOptionalJSON(text));

  if (!parsed.success || parsed.data.lineID !== lineID) {
    return null;
  }

  const folder = join(dirname(mark), parsed.data.folder);

  return existsSync(folder) ? folder : null;
}

// A mark cut short, or in another shape, names no copy this start can trust.
function parseOptionalJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return undefined;
  }
}

async function writeVersionCopy(
  store: Store,
  request: UpgradeCopyRequest,
  mark: string,
): Promise<string> {
  const ledger = await store.readMigrations([]);

  const folder = resolveFreeFolder(`${request.dataPath}.schema-${String(ledger.ran)}`);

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
  writeMark(mark, JSON.stringify({ version: 1, folder: basename(folder), lineID }));

  return folder;
}

// A restore of older data brings back a count of migrations that an earlier copy may already
// name. That copy holds other data, so the new one takes the next free name beside it.
function resolveFreeFolder(first: string): string {
  let folder = first;

  for (let taken = 2; existsSync(folder); taken += 1) {
    folder = `${first}-${String(taken)}`;
  }

  return folder;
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
// restore of older data, and so does every other copy of its version, which holds other data. Of
// the rest, the ones of the highest versions stay. Only the copy just taken keeps its keys.
function removeOtherCopies(request: UpgradeCopyRequest, folder: string): void {
  const parent = dirname(request.dataPath);
  const prefix = `${basename(request.dataPath)}.schema-`;
  const copies = collectCopies(readdirSync(parent), prefix);
  const version = copies.find((copy) => join(parent, copy.name) === folder)?.version;
  const others = copies.filter((copy) => join(parent, copy.name) !== folder);
  const ranked = others.filter((copy) => copy.version !== version);

  for (const copy of others) {
    const path = join(parent, copy.name);

    if (copy.version === version || ranked.indexOf(copy) < KEPT_COPIES - 1) {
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

// The whole copies among the names, newest first: by version, then the later of two copies at one
// version, which a restore of older data makes.
function collectCopies(
  names: readonly string[],
  prefix: string,
): { readonly name: string; readonly version: number }[] {
  return names
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) => {
      const parts = name.slice(prefix.length).split('-');
      const [version, taken = '1'] = parts;

      return version === undefined ||
        parts.length > 2 ||
        !parts.every((part) => /^\d+$/u.test(part))
        ? []
        : [{ name, version: Number(version), taken: Number(taken) }];
    })
    .toSorted((left, right) => right.version - left.version || right.taken - left.taken)
    .map((copy) => ({ name: copy.name, version: copy.version }));
}
