import type { AnyFeature, TableFacts } from '../types.ts';

// Why the table doesn't fit the features that bring others, or null. No table means nothing to
// compare, as in a host that a test starts.
export function findBroughtIssue(
  table: TableFacts | undefined,
  features: readonly AnyFeature[],
): string | null {
  if (table === undefined) {
    return null;
  }

  for (const feature of features) {
    if (feature.features === null) {
      continue;
    }

    if (table.bringers?.includes(feature.name) !== true) {
      return `${feature.name} brings features, and the capabilities table was made without it`;
    }

    const unknown = feature.usableBy.find((caller) => table.callers?.includes(caller) !== true);

    if (unknown !== undefined) {
      return `${feature.name} lets ${unknown} use what it brings, and the capabilities table knows no ${unknown}`;
    }
  }

  return null;
}
