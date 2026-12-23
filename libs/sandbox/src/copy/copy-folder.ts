import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { collectCopyBatches } from './collect-copy-batches.ts';
import { collectNameLists } from './collect-name-lists.ts';
import { copyLargeFile } from './copy-large-file.ts';
import { findFolderMismatch } from './find-folder-mismatch.ts';
import { readFolderEntries } from './read-folder-entries.ts';
import { runCopyStep } from './run-copy-step.ts';
import { toByteString } from './to-byte-string.ts';
import { toBytes } from './to-bytes.ts';
import type { FolderEnds, FolderEntry } from './types.ts';

export interface CopyFolderOptions {
  // what to leave behind, such as a browser's caches, as paths from the folder's root
  readonly skipped?: readonly string[];

  // The entries one listing returns. The default keeps its output under the limit of one exec.
  readonly pageEntries?: number;
}

export interface CopiedFolder {
  readonly files: number;
  readonly bytes: number;
}

const PAGE_ENTRIES = 200;

// Copies one folder into another sandbox, with file bytes and modes, folder modes and symlinks. It
// throws unless the new folder then lists the same entries as the old one, and it removes nothing
// from the old sandbox.
export async function copyFolder(
  ends: FolderEnds,
  options: CopyFolderOptions = {},
): Promise<CopiedFolder> {
  // The commands run from the root, so a path below it reads the same in every runtime.
  const rooted = { ...ends, source: toRootPath(ends.source), target: toRootPath(ends.target) };

  invariant((options.pageEntries ?? PAGE_ENTRIES) > 0, 'a listing holds at least one entry');

  const listing = {
    pageEntries: options.pageEntries ?? PAGE_ENTRIES,
    skipped: options.skipped ?? [],
    signal: ends.signal,
  };

  const entries = await readFolderEntries(ends.from, rooted.source, listing);

  // An empty folder replaces nothing, because it may be a disk that an earlier stop left empty.
  if (entries.length === 0) {
    await runCopyStep(ends.to, ['mkdir', '-p', '--', rooted.target], { signal: ends.signal });

    return { files: 0, bytes: 0 };
  }

  await writeEntries(rooted, entries);

  // The new folder is listed whole, so nothing else is left in it.
  const held = await readFolderEntries(ends.to, rooted.target, { ...listing, skipped: [] });

  const mismatch = findFolderMismatch(entries, held);

  if (mismatch !== null) {
    throw new Error(`the new disk differs from the old one in ${ends.target}: ${mismatch}`);
  }

  const files = entries.filter((entry) => entry.kind === 'file');

  return { files: files.length, bytes: files.reduce((sum, entry) => sum + entry.bytes, 0) };
}

function toRootPath(path: string): string {
  const rooted = path.replace(/^\/+/u, '');

  if (!path.startsWith('/') || rooted === '' || path.split('/').includes('..')) {
    throw new Error(`a copied folder needs an absolute path below the root: ${path}`);
  }

  return rooted;
}

async function writeEntries(ends: FolderEnds, entries: readonly FolderEntry[]): Promise<void> {
  // a failed earlier copy may have left some of the folder behind
  await runCopyStep(
    ends.to,
    ['sh', '-c', 'rm -rf -- "$1" && mkdir -p -- "$1"', 'sh', ends.target],
    { signal: ends.signal },
  );

  const dirs = entries.filter((entry) => entry.kind === 'dir');
  const source = toByteString(ends.source);
  const target = toByteString(ends.target);

  await writeDirs(
    ends,
    dirs.map((entry) => join(target, entry.path)),
  );

  const plan = collectCopyBatches(entries);

  for (const batch of plan.batches) {
    await copyBatch(ends, batch);
  }

  for (const entry of plan.large) {
    const paths = { source: join(source, entry.path), target: join(target, entry.path) };

    await copyLargeFile(ends, paths, entry);
  }

  // A folder whose mode forbids writing takes no more, so the modes go on last, and deepest first.
  await writeDirModes(
    ends,
    dirs.toReversed().map((entry) => `${entry.mode}\0${join(target, entry.path)}\0`),
  );
}

async function writeDirs(ends: FolderEnds, paths: readonly string[]): Promise<void> {
  for (const stdin of collectNameLists(paths.map((path) => `${path}\0`))) {
    await runCopyStep(ends.to, ['xargs', '-0', 'mkdir', '-p', '--'], {
      stdin,
      signal: ends.signal,
    });
  }
}

// One archive of the old disk's files goes to the new disk on standard input, so neither disk holds
// it. The names go NUL-separated on standard input, so no name reads as an option.
async function copyBatch(ends: FolderEnds, batch: readonly FolderEntry[]): Promise<void> {
  const names = toBytes(batch.map((entry) => `${entry.path}\0`).join(''));

  const archive = await runCopyStep(
    ends.from,
    [
      'tar',
      '--create',
      '--file=-',
      '--format=gnu',
      '--hard-dereference',
      '--no-recursion',
      '--null',
      '--verbatim-files-from',
      `--directory=${ends.source}`,
      '--files-from=-',
    ],
    { stdin: names, signal: ends.signal },
  );

  if (archive.isCut) {
    throw new Error(`an archive of ${ends.source} passes the output limit of one exec`);
  }

  await runCopyStep(
    ends.to,
    [
      'tar',
      '--extract',
      '--file=-',
      '--preserve-permissions',
      '--no-same-owner',
      `--directory=${ends.target}`,
    ],
    { stdin: archive.bytes, signal: ends.signal },
  );
}

// Each pair is a mode and a path.
async function writeDirModes(ends: FolderEnds, pairs: readonly string[]): Promise<void> {
  for (const stdin of collectNameLists(pairs)) {
    await runCopyStep(ends.to, ['xargs', '-0', '-n', '2', 'chmod', '--'], {
      stdin,
      signal: ends.signal,
    });
  }
}
