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

// A shell drops a newline at the end of a substitution, so each skipped path gets an x that comes
// off again. It gives the status of a pipe's last command alone, so each command's goes round on
// descriptor 3, and the drain after head keeps the others from ending on a closed pipe.
const LIST_SCRIPT = [
  String.raw`if [ ! -d "$1" ]; then [ ! -e "$1" ] && exit 0; echo 'it is no folder' >&2; exit 1; fi; `,
  String.raw`cd -- "$1" || exit 1; first=$2; count=$3; shift 3; `,
  String.raw`n=$#; while [ "$n" -gt 0 ]; do `,
  String.raw`pattern=$(printf %sx "$1" | sed 's/[][*?\\]/\\&/g'); shift; `,
  String.raw`set -- "$@" -path "./$`,
  String.raw`{pattern%x}" -prune -o; n=$((n - 1)); done; `,
  String.raw`exec 4>&1; codes=$( { { find . -mindepth 1 "$@" \( -type f -o -type d -o -type l \) `,
  String.raw`-printf '%y\0%m\0%s\0%l\0%P\0'; echo "$?" >&3; } | `,
  String.raw`{ tail -z -n +"$first"; echo "$?" >&3; } | `,
  String.raw`{ head -z -n "$count"; echo "$?" >&3; cat > /dev/null; } >&4; } 3>&1 ); `,
  String.raw`case "$codes" in *[1-9]*) exit 1;; esac`,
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
