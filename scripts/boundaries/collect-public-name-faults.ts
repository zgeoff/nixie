import type { ExportedName } from './types.ts';

interface PublicEntry {
  // relative to the repo root, such as modules/kernel/src/index.ts
  readonly file: string;

  readonly source: string;
}

// The names that stay with no user.
const keptNames = new Set([
  // a distribution that wants no consent passes it as its policy
  'allowAll',

  // a feature that writes its attempt as a function of its own types it with this
  'AttemptContext',
]);

// Returns one line per name that an entry exports and no product code uses, and per entry that
// exports names without listing them.
export function collectPublicNameFaults(
  entries: readonly PublicEntry[],
  unusedNames: readonly ExportedName[],
): string[] {
  return entries.flatMap((entry) => [
    ...collectStarFault(entry),
    ...unusedNames
      .filter(
        (unused) =>
          unused.file === entry.file &&
          !entry.file.includes('/test-utils/') &&
          !keptNames.has(unused.name),
      )
      .map(
        (unused) =>
          `${entry.file} exports ${unused.name}, which no product code uses. Remove it from this file, and export it in the change that first uses it. A use in a test doesn't count: in the package's own tests, import the file that declares it, and export a helper for other packages' tests from ./test-utils`,
      ),
  ]);
}

function collectStarFault(entry: PublicEntry): string[] {
  return /^\s*export\s+(?:type\s+)?\*/mu.test(entry.source)
    ? [
        `${entry.file} has an "export *", which can make a name public without anyone noticing. Export each name by itself`,
      ]
    : [];
}
