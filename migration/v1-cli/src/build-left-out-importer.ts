import type { FeatureImporter, V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { HeldRows } from './types.ts';

export interface LeftOutParts {
  // The features of the area that the distribution has not.
  readonly missing: readonly string[];

  // The rows that hold what the area kept, beside every row of the tables that the importer claims.
  readonly held: HeldRows;
}

const NO_ROWS = {
  kind: 'rows',
  imported: 0,
  skipped: 0,
  pending: 0,
  unrepresentable: 0,
} as const;

// Stands in for the importer of an area that the distribution leaves out. It refuses when v1 kept
// anything of it, because the log takes nothing more once nixie has started.
export function buildLeftOutImporter(
  importer: Pick<FeatureImporter, 'name' | 'tables'>,
  parts: LeftOutParts,
): FeatureImporter {
  const missing = parts.missing.join(' and no ');

  const conditions: HeldRows = {
    ...Object.fromEntries(importer.tables.map((table) => [table, 'TRUE'])),
    ...parts.held,
  };

  return {
    name: importer.name,
    tables: importer.tables,
    check: (source) => {
      const held = Object.entries(conditions).flatMap(([table, condition]) =>
        readRowCount(source, table, condition) > 0 ? [table] : [],
      );

      if (held.length === 0) {
        return Promise.resolve([]);
      }

      return Promise.resolve([
        {
          code: 'feature-left-out',
          detail: `your distribution has no ${missing}, and v1 holds rows of it in ${held.join(', ')}. Add the feature to your distribution and import again.`,
        },
      ]);
    },
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: Object.fromEntries(importer.tables.map((table) => [table, NO_ROWS])),
        unseen: [
          {
            what: `v1's ${importer.name}`,
            detail: `your distribution has no ${missing}, so nothing of it came over`,
          },
        ],
      }),
    verify: () => Promise.resolve([]),
  };
}

const countRow = z.object({ rows: z.int() });

// A table that this v1 never made holds nothing.
function readRowCount(source: V1Source, table: string, condition: string): number {
  const made = source.get(
    `select name from sqlite_master where type = 'table' and name = ?`,
    table,
  );

  if (made === undefined) {
    return 0;
  }

  const counted = source.get(`select count(*) as rows from "${table}" where ${condition}`);

  return countRow.parse(counted).rows;
}
