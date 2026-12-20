import type { AnyFeature, TableFacts } from '../types.ts';

// Why the capabilities table doesn't fit the features that bring others, or null: each such feature
// must be one the table was made with, and each caller its usableBy names must be one of the table's.
export function findBroughtIssue(
  table: TableFacts,
  features: readonly AnyFeature[],
): string | null {
  for (const feature of features) {
    if (feature.features === null) {
      continue;
    }

    if (!table.bringers.includes(feature.name)) {
      return `${feature.name} brings features, and the capabilities table was made without it`;
    }

    const unknown = feature.usableBy.find((caller) => !table.callers.includes(caller));

    if (unknown !== undefined) {
      return `${feature.name} lets ${unknown} use what it brings, and the capabilities table knows no ${unknown}`;
    }
  }

  return null;
}
