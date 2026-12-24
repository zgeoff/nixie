import type { ExportedName, PublicEntry } from './types.ts';

// The names that stay with no user.
const keptNames = new Set([
  // a distribution that wants no consent passes it as its policy
  'allowAll',

  // a feature that writes its attempt as a function of its own types it with this
  'AttemptContext',
]);

interface UnusedNames {
  // the names that no product code uses, whatever tests do with them
  readonly inProduct: readonly ExportedName[];

  // the names that nothing uses, tests included
  readonly anywhere: readonly ExportedName[];
}

// Returns one line per name that an entry exports and nobody uses, and per entry that exports names
// without listing them or hides one from the check. A use in a test counts for the names of ./test-utils alone.
export function collectPublicNameFaults(
  entries: readonly PublicEntry[],
  unused: UnusedNames,
): string[] {
  return entries.flatMap((entry) => {
    const names = (entry.isForTests ? unused.anywhere : unused.inProduct).filter(
      (found) => found.file === entry.file && (entry.isForTests || !keptNames.has(found.name)),
    );

    const star = entry.hasStar
      ? [
          `${entry.file} has an "export *", which can make a name public without anyone noticing. Export each name by itself`,
        ]
      : [];

    const tag = entry.hasHidingTag
      ? [
          `${entry.file} has a comment with @public, @internal, @beta or @alias, which hides a name from this check. Remove the tag`,
        ]
      : [];

    return [...star, ...tag, ...names.map((found) => renderFault(entry, found.name))];
  });
}

function renderFault(entry: PublicEntry, name: string): string {
  return entry.isForTests
    ? `${entry.file} exports ${name}, which nothing uses. Remove it from this file. In the package's own tests, import the file that declares it`
    : `${entry.file} exports ${name}, which no product code uses. Remove it from this file, and export it in the change that first uses it. A use in a test doesn't count: in the package's own tests, import the file that declares it, and export a helper for other packages' tests from ./test-utils`;
}
