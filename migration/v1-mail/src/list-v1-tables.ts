import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';

const tableRow = z.object({ name: z.string() });

// A v1 from before a feature has none of the feature's tables.
export function listV1Tables(source: V1Source): ReadonlySet<string> {
  return new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((row) => tableRow.parse(row).name),
  );
}
