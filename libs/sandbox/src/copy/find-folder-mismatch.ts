import type { FolderEntry } from './types.ts';

// Names the first entry that the 2 listings do not share, or null when they match. Entries compare
// by kind, mode, symlink target and, for a file, size.
export function findFolderMismatch(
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

    if (!isSameEntry(found, entry)) {
      return `${toText(path)} has other contents or permissions`;
    }
  }

  const extra = [...heldByPath.keys()].find((path) => !oldByPath.has(path));

  return extra === undefined ? null : `${toText(extra)} is extra`;
}

// a name as text for a message, which may lose bytes that are no text
function toText(byteString: string): string {
  return Buffer.from(byteString, 'latin1').toString();
}

function isSameEntry(one: FolderEntry, other: FolderEntry): boolean {
  return (
    one.kind === other.kind &&
    one.mode === other.mode &&
    one.bytes === other.bytes &&
    one.target === other.target
  );
}
