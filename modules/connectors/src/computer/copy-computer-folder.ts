import { join } from 'node:path';
import type { Sandbox } from '@heynixie/sandbox';
import { collectCopyBatches } from './collect-copy-batches';

// what a computer disk keeps under the guest's home: Chromium's profile and the assistant's files
export const computerFolders = ['profile', 'files'] as const;

export type ComputerFolder = (typeof computerFolders)[number];

export interface FolderEnds {
  readonly from: Sandbox;
  readonly fromEnv: Readonly<Record<string, string>>;
  readonly to: Sandbox;
  readonly toEnv: Readonly<Record<string, string>>;
  readonly folder: ComputerFolder;

  // stops the copy between its steps, and ends the exec that runs
  readonly signal?: AbortSignal;
}

export interface CopiedFolder {
  readonly files: number;
  readonly bytes: number;
}

interface CopyOptions {
  // the entries one listing returns, which a test lowers to reach a second page with few files
  readonly pageEntries?: number;
}

// the entries one listing returns, which keeps its output under the 1 MiB limit of one exec
const pageEntries = 200;

// Chromium's caches, which it builds again, by their path from the profile's root
const profileCaches = [
  'Default/Cache',
  'Default/Code Cache',
  'Default/GPUCache',
  'Default/DawnWebGPUCache',
  'Default/DawnGraphiteCache',
] as const;

// Copies one folder into another sandbox, with file bytes and modes, directory modes and symlinks,
// less the browser's caches of the profile. It throws unless the new folder lists the same entries
// as the old one, and removes nothing from the old disk.
export async function copyComputerFolder(
  ends: FolderEnds,
  options: CopyOptions = {},
): Promise<CopiedFolder> {
  const fromHome = await ends.from.resolveHome(ends.fromEnv);
  const toHome = await ends.to.resolveHome(ends.toEnv);

  const source = toRootPath(join(fromHome.copyPath, ends.folder));
  const target = toRootPath(join(toHome.copyPath, ends.folder));
  const pageSize = options.pageEntries ?? pageEntries;
  const skipped = ends.folder === 'profile' ? profileCaches : [];
  const listing = { pageSize, skipped, signal: ends.signal };

  const entries = await readFolderEntries(ends.from, source, listing);

  // An empty folder replaces nothing. A disk that a stop left with no copy state is empty, and would
  // otherwise wipe what another disk gave the new one.
  if (entries.length === 0) {
    await runStep(ends.to, ['mkdir', '-p', '--', target], { signal: ends.signal });

    return { files: 0, bytes: 0 };
  }

  // a failed earlier copy may have left some of the folder behind
  await runStep(ends.to, ['sh', '-c', 'rm -rf -- "$1" && mkdir -p -- "$1"', 'sh', target], {
    signal: ends.signal,
  });

  const paths = { source, target };
  const dirs = entries.filter((entry) => entry.kind === 'dir');

  await writeDirs(ends, paths, dirs);

  const plan = collectCopyBatches(entries);

  for (const batch of plan.batches) {
    await copyBatch(ends, paths, batch);
  }

  for (const entry of plan.large) {
    const from = join(toByteString(source), entry.path);

    await copyFile(ends, { from, to: join(toByteString(target), entry.path) }, entry);
  }

  // a folder whose mode forbids writing takes no more, so the modes go on last
  await writeDirModes(ends, paths, dirs);

  const held = await readFolderEntries(ends.to, target, listing);

  const mismatch = findMismatch(entries, held);

  if (mismatch !== null) {
    throw new Error(`the new disk differs from the old one in ${ends.folder}: ${mismatch}`);
  }

  const files = entries.filter((entry) => entry.kind === 'file');

  return { files: files.length, bytes: files.reduce((sum, entry) => sum + entry.bytes, 0) };
}

// The guest's exec runs from the root, so a path below it reads the same for every adapter.
function toRootPath(path: string): string {
  return path.replace(/^\/+/u, '');
}

export interface FolderEntry {
  readonly kind: 'file' | 'dir' | 'link';

  // the permission bits in octal, such as 644
  readonly mode: string;

  // the bytes of a file, and 0 for any other kind
  readonly bytes: number;

  // where a link points, and an empty string for any other kind
  readonly target: string;

  // the path and the target hold one byte in each character, so a name of any bytes stays itself
  readonly path: string;
}

const fieldsPerEntry = 5;

interface Listing {
  readonly pageSize: number;
  readonly skipped: readonly string[];
  readonly signal: AbortSignal | undefined;
}

async function readFolderEntries(
  sandbox: Sandbox,
  folder: string,
  listing: Listing,
): Promise<FolderEntry[]> {
  const entries: FolderEntry[] = [];
  const script = buildListScript(listing.skipped);

  for (;;) {
    const firstField = entries.length * fieldsPerEntry + 1;

    const result = await runStep(
      sandbox,
      [
        'sh',
        '-c',
        script,
        'sh',
        folder,
        String(firstField),
        String(listing.pageSize * fieldsPerEntry),
      ],
      { signal: listing.signal },
    );

    if (result.isCut) {
      throw new Error(`the listing of ${folder} passes the output limit of one exec`);
    }

    // never as text, which would merge 2 names that differ only in bytes that are no text
    const page = parseFolderEntries(Buffer.from(result.bytes).toString('latin1'));

    entries.push(...page);

    if (page.length < listing.pageSize) {
      return entries;
    }
  }
}

// A folder lists a page of its entries at a time. It keeps files, directories and symlinks: a
// socket or a pipe holds no data. It never enters a skipped path.
function buildListScript(skipped: readonly string[]): string {
  const prune =
    skipped.length === 0
      ? ''
      : `\\( ${skipped.map((path) => `-path './${path}'`).join(' -o ')} \\) -prune -o `;

  return (
    String.raw`[ -d "$1" ] || exit 0; cd -- "$1" && find . -mindepth 1 ` +
    prune +
    String.raw`\( -type f -o -type d -o -type l \) ` +
    String.raw`-printf '%y\0%m\0%s\0%l\0%P\0' | tail -z -n +"$2" | head -z -n "$3"`
  );
}

interface StepOutput {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly isCut: boolean;
}

interface StepInput {
  readonly stdin?: Uint8Array | undefined;
  readonly signal?: AbortSignal | undefined;
}

async function runStep(
  sandbox: Sandbox,
  argv: readonly string[],
  input: StepInput = {},
): Promise<StepOutput> {
  input.signal?.throwIfAborted();

  const result = await sandbox.exec(
    { argv, cwd: '/', ...(input.stdin === undefined ? {} : { stdin: input.stdin }) },
    input.signal,
  );

  if (result.code !== 0) {
    const stderr = new TextDecoder().decode(result.stderr.bytes);

    throw new Error(
      `a step of the folder copy failed with ${result.signal ?? String(result.code)}: ${stderr}`,
    );
  }

  return { bytes: result.stdout.bytes, isCut: result.stdout.isCut };
}

// Splits the NUL-separated output of the listing into entries.
export function parseFolderEntries(output: string): FolderEntry[] {
  const fields = output.split('\0');

  // the output ends with a NUL, which leaves one empty piece
  fields.pop();

  if (fields.length % fieldsPerEntry !== 0) {
    throw new Error('the listing of a folder ended in the middle of an entry');
  }

  const entries: FolderEntry[] = [];

  for (let index = 0; index < fields.length; index += fieldsPerEntry) {
    const [type = '', mode = '', bytes = '', target = '', path = ''] = fields.slice(
      index,
      index + fieldsPerEntry,
    );

    entries.push(buildFolderEntry({ type, mode, bytes, target, path }));
  }

  return entries;
}

interface ListedFields {
  readonly type: string;
  readonly mode: string;
  readonly bytes: string;
  readonly target: string;
  readonly path: string;
}

function buildFolderEntry(fields: ListedFields): FolderEntry {
  if (fields.type === 'd') {
    return { kind: 'dir', mode: fields.mode, bytes: 0, target: '', path: fields.path };
  }

  if (fields.type === 'l') {
    return { kind: 'link', mode: fields.mode, bytes: 0, target: fields.target, path: fields.path };
  }

  return {
    kind: 'file',
    mode: fields.mode,
    bytes: Number(fields.bytes),
    target: '',
    path: fields.path,
  };
}

interface FolderPaths {
  readonly source: string;
  readonly target: string;
}

async function writeDirs(
  ends: FolderEnds,
  paths: FolderPaths,
  dirs: readonly FolderEntry[],
): Promise<void> {
  const target = toByteString(paths.target);
  const names = dirs.map((entry) => `${join(target, entry.path)}\0`);

  for (const stdin of collectNameLists(names)) {
    await runStep(ends.to, ['xargs', '-0', 'mkdir', '-p', '--'], { stdin, signal: ends.signal });
  }
}

// a path of this program's own text, with one byte in each character, to join with a listed name
function toByteString(path: string): string {
  return Buffer.from(path).toString('latin1');
}

// the most bytes of names that one exec takes on its standard input
const nameListBytes = 512 * 1024;

// Joins the items into standard inputs of a bounded size, and never splits one.
function collectNameLists(items: readonly string[]): Uint8Array[] {
  const lists: string[] = [];
  let current = '';

  for (const item of items) {
    if (current !== '' && current.length + item.length > nameListBytes) {
      lists.push(current);

      current = '';
    }

    current += item;
  }

  if (current !== '') {
    lists.push(current);
  }

  return lists.map((list) => toBytes(list));
}

// the bytes of a string that holds one byte in each character
function toBytes(byteString: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(byteString, 'latin1'));
}

// One archive of the old disk's files goes to the new disk on standard input, so neither disk holds
// it. The names go NUL-separated on standard input, so no name reads as an option.
async function copyBatch(
  ends: FolderEnds,
  paths: FolderPaths,
  batch: readonly FolderEntry[],
): Promise<void> {
  const names = toBytes(batch.map((entry) => `${entry.path}\0`).join(''));

  const archive = await runStep(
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
      `--directory=${paths.source}`,
      '--files-from=-',
    ],
    { stdin: names, signal: ends.signal },
  );

  if (archive.isCut) {
    throw new Error(`an archive of ${ends.folder} passes the output limit of one exec`);
  }

  await runStep(
    ends.to,
    [
      'tar',
      '--extract',
      '--file=-',
      '--preserve-permissions',
      '--no-same-owner',
      `--directory=${paths.target}`,
    ],
    { stdin: archive.bytes, signal: ends.signal },
  );
}

interface FilePaths {
  readonly from: string;
  readonly to: string;
}

// One exec of a sandbox returns at most 1 MiB of output, so a file moves in pieces of that size.
const chunkBytes = 1024 * 1024;

// An argument of an exec is text, so a path goes as its escaped bytes and the shell builds it again.
// The x keeps a newline at the end of the name.
const readPathScript = `path=$(printf %bx "$1"); path=\${path%x}; `;

// The shell opens the file, because the dd of uutils refuses an argument that is not UTF-8.
const readChunkScript = `${readPathScript}dd bs=1048576 skip="$2" count=1 status=none < "$path"`;

// The mode goes on with the last piece, because a file whose mode forbids writing takes no more.
const startFileScript = `${readPathScript}cat > "$path" && { [ -z "$2" ] || chmod -- "$2" "$path"; }`;
const appendFileScript = `${readPathScript}cat >> "$path" && { [ -z "$2" ] || chmod -- "$2" "$path"; }`;

async function copyFile(ends: FolderEnds, paths: FilePaths, entry: FolderEntry): Promise<void> {
  const chunks = Math.max(1, Math.ceil(entry.bytes / chunkBytes));

  for (let index = 0; index < chunks; index += 1) {
    const expectedBytes = Math.min(chunkBytes, entry.bytes - index * chunkBytes);

    const read = await runStep(
      ends.from,
      ['sh', '-c', readChunkScript, 'sh', toEscapedPath(paths.from), String(index)],
      { signal: ends.signal },
    );

    if (read.isCut || read.bytes.byteLength !== expectedBytes) {
      throw new Error(
        `the old disk gave ${String(read.bytes.byteLength)} bytes of ${toText(entry.path)}`,
      );
    }

    const script = index === 0 ? startFileScript : appendFileScript;
    const mode = index === chunks - 1 ? entry.mode : '';

    await runStep(ends.to, ['sh', '-c', script, 'sh', toEscapedPath(paths.to), mode], {
      stdin: read.bytes,
      signal: ends.signal,
    });
  }
}

// printable ASCII stays as it is, and every other byte and the backslash become an octal escape
function toEscapedPath(byteString: string): string {
  return byteString.replaceAll(
    /[^ -~]|\\/gu,
    (byte) => `\\0${(byte.codePointAt(0) ?? 0).toString(8).padStart(3, '0')}`,
  );
}

// a name as text for a message, which may lose bytes that are no text
function toText(byteString: string): string {
  return Buffer.from(byteString, 'latin1').toString();
}

// Deepest first, as the listing names a folder before what it holds. Each pair is a mode and a path.
async function writeDirModes(
  ends: FolderEnds,
  paths: FolderPaths,
  dirs: readonly FolderEntry[],
): Promise<void> {
  const target = toByteString(paths.target);
  const pairs = dirs.toReversed().map((entry) => `${entry.mode}\0${join(target, entry.path)}\0`);

  for (const stdin of collectNameLists(pairs)) {
    await runStep(ends.to, ['xargs', '-0', '-n', '2', 'chmod', '--'], {
      stdin,
      signal: ends.signal,
    });
  }
}

// Names the first entry that the 2 listings do not share, or null when they match. Entries
// compare by kind, mode, symlink target and, for a file, size.
export function findMismatch(
  old: readonly FolderEntry[],
  held: readonly FolderEntry[],
): string | null {
  const oldByPath = new Map(old.map((entry) => [entry.path, entry]));
  const heldByPath = new Map(held.map((entry) => [entry.path, entry]));

  for (const [path, entry] of oldByPath) {
    const found = heldByPath.get(path);

    if (found === undefined) {
      return `${toText(path)} is missing`;
    }

    if (JSON.stringify(found) !== JSON.stringify(entry)) {
      return `${toText(path)} has other contents or permissions`;
    }
  }

  const extra = [...heldByPath.keys()].find((path) => !oldByPath.has(path));

  return extra === undefined ? null : `${toText(extra)} is extra`;
}
