import type { InstalledOperation } from '../kernel-parts.ts';
import type { Installed } from '../types.ts';
import { buildLazyListing } from './build-listing.ts';

// The policy asks at every check, and reads few of the schemas, so no schema is turned into JSON
// Schema until something reads it.
export function buildInstalled(
  operations: readonly InstalledOperation[],
  subjectTypes: ReadonlySet<string>,
): Installed {
  return {
    operations: operations.map((entry) => {
      const brought = entry.broughtBy === null ? {} : { broughtBy: entry.broughtBy };

      return buildLazyListing(entry, brought);
    }),
    subjectTypes,

    // No worker, runner or service declares yet that it goes outside.
    works: new Set(),
  };
}
