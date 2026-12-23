import type { Guest } from '../types.ts';
import { FIELDS_PER_ENTRY } from './constants.ts';
import { parseFolderEntries } from './parse-folder-entries.ts';
import { runCopyStep } from './run-copy-step.ts';
import type { FolderEntry } from './types.ts';

interface FolderListing {
  readonly pageEntries: number;

  // paths from the folder's root, which the listing never enters
  readonly skipped: readonly string[];
  readonly signal: AbortSignal | undefined;
}

// The listing keeps files, folders and symlinks: a socket or a pipe holds no data. It turns each
// skipped path into a find test, with its pattern characters escaped.
const LIST_SCRIPT = [
  String.raw`[ -d "$1" ] || exit 0; cd -- "$1" || exit 1; first=$2; count=$3; shift 3; `,
  String.raw`n=$#; while [ "$n" -gt 0 ]; do `,
  String.raw`pattern=$(printf %s "$1" | sed 's/[][*?\\]/\\&/g'); shift; `,
  String.raw`set -- "$@" -path "./$pattern" -prune -o; n=$((n - 1)); done; `,
  String.raw`find . -mindepth 1 "$@" \( -type f -o -type d -o -type l \) `,
  String.raw`-printf '%y\0%m\0%s\0%l\0%P\0' | tail -z -n +"$first" | head -z -n "$count"`,
].join('');

// Reads a page of entries at a time, because one exec's output has a limit. A folder that is
// missing has none.
export async function readFolderEntries(
  guest: Pick<Guest, 'exec'>,
  folder: string,
  listing: FolderListing,
): Promise<readonly FolderEntry[]> {
  const entries: FolderEntry[] = [];

  for (;;) {
    const first = String(entries.length * FIELDS_PER_ENTRY + 1);
    const count = String(listing.pageEntries * FIELDS_PER_ENTRY);

    const result = await runCopyStep(
      guest,
      ['sh', '-c', LIST_SCRIPT, 'sh', folder, first, count, ...listing.skipped],
      { signal: listing.signal },
    );

    if (result.isCut) {
      throw new Error(`the listing of ${folder} passes the output limit of one exec`);
    }

    // never as text, which would merge 2 names that differ only in bytes that are no text
    const page = parseFolderEntries(Buffer.from(result.bytes).toString('latin1'));

    entries.push(...page);

    if (page.length < listing.pageEntries) {
      return entries;
    }
  }
}
