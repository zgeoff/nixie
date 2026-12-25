import { CODE_RUN_LIMITS } from '../constants.ts';

export interface OutFile {
  // relative to the work folder, such as out/totals.png
  readonly path: string;
  readonly bytes: number;
}

export interface OutListing {
  // in path order
  readonly files: readonly OutFile[];

  // How many files have a name that is not UTF-8. No text can name one, so nothing can copy it out.
  readonly leftOut: number;
}

// Parses what `find /work/out -type f -printf '%s %P\0'` prints: each entry is a size, a space and
// the path below out/, ended by a NUL. A path may hold a space or a newline, so an entry splits at
// its first space only.
export function collectOutListing(output: Uint8Array): OutListing {
  const files: OutFile[] = [];
  let leftOut = 0;

  for (const entry of splitAtNul(output)) {
    const text = decodeEntry(entry);

    if (text === null) {
      leftOut += 1;
      continue;
    }

    const space = text.indexOf(' ');
    const bytes = Number(text.slice(0, space));

    if (space > 0 && Number.isSafeInteger(bytes)) {
      files.push({ path: `out/${text.slice(space + 1)}`, bytes });
    }
  }

  return {
    files: files.toSorted((first, second) => (first.path < second.path ? -1 : 1)),
    leftOut,
  };
}

function splitAtNul(output: Uint8Array): Uint8Array[] {
  const entries: Uint8Array[] = [];
  let start = 0;

  for (let end = output.indexOf(0); end !== -1; end = output.indexOf(0, start)) {
    entries.push(output.subarray(start, end));

    start = end + 1;
  }

  return entries;
}

// Null for a name in another encoding. A lenient decode would give the path of a file that is not
// there.
function decodeEntry(entry: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(entry);
  } catch {
    return null;
  }
}

export function sumBytes(listed: readonly OutFile[]): number {
  return listed.reduce((sum, file) => sum + file.bytes, 0);
}

// whether out/ holds more files or more bytes than a code run returns; a listing that the exec cap
// cut counts as past the limit
export function isFilesLimitPassed(listed: readonly OutFile[], isCut: boolean): boolean {
  return (
    isCut ||
    listed.length > CODE_RUN_LIMITS.outputFiles ||
    sumBytes(listed) > CODE_RUN_LIMITS.outputBytes
  );
}
