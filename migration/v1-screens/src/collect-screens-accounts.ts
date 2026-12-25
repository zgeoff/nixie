import type { ImportReport, TableAccount } from '@heynixie/v1-import/extension';
import { V1_SCREEN_TABLES } from './constants.ts';
import type { ScreensPlan } from './types.ts';

// What became of the rows of each table, and why each one that stayed out did.
export function collectScreensAccounts(
  rowCounts: ReadonlyMap<string, number>,
  imported: ScreensPlan['imported'],
): Pick<ImportReport, 'accounted' | 'excluded'> {
  const tables = Object.entries(V1_SCREEN_TABLES).map(([table, reason]) => {
    const rows = rowCounts.get(table) ?? 0;
    const came = imported.get(table) ?? 0;

    return { table, reason, came, stayed: rows - came };
  });

  return {
    accounted: Object.fromEntries(
      tables.map((entry): [string, TableAccount] => [
        entry.table,
        {
          kind: 'rows',
          imported: entry.came,
          skipped: entry.stayed,
          pending: 0,
          unrepresentable: 0,
        },
      ]),
    ),
    excluded: tables
      .filter((entry) => entry.stayed > 0)
      .map((entry) => ({ table: entry.table, rows: entry.stayed, reason: entry.reason })),
  };
}
