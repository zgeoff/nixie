import type { AnyFeature, TableFacts } from '../types.ts';

// Why the capabilities table doesn't fit the features that bring others, or null: each such feature
// must be one the table was made with, letting the same callers use what it brings, and each caller
// its usableBy names must be one of the table's.
export function findBroughtIssue(
  table: TableFacts,
  features: readonly AnyFeature[],
): string | null {
  for (const feature of features) {
    if (feature.features === null) {
      continue;
    }

    const bringer = table.bringers.find((made) => made.name === feature.name);

    if (bringer === undefined) {
      return `${feature.name} brings features, and the capabilities table was made without it`;
    }

    if (!isSameCallers(bringer.usableBy, feature.usableBy)) {
      return `${feature.name} lets ${feature.usableBy.join(', ')} use what it brings, and the capabilities table was made with a ${feature.name} that lets ${bringer.usableBy.join(', ')} use it`;
    }

    const unknown = feature.usableBy.find((caller) => !table.callers.includes(caller));

    if (unknown !== undefined) {
      return `${feature.name} lets ${unknown} use what it brings, and the capabilities table knows no ${unknown}`;
    }
  }

  return null;
}

function isSameCallers(left: readonly string[], right: readonly string[]): boolean {
  const sortedRight = right.toSorted();

  return (
    left.length === right.length &&
    left.toSorted().every((caller, index) => caller === sortedRight[index])
  );
}
