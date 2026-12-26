import type { Refusal } from '../types.ts';
import type { V1TableHome } from './v1-tables.ts';

type TableClass = 'imported' | 'derived' | 'empty' | 'no-feature-yet' | 'not-supported' | 'lapsed';

export interface TableEntry {
  readonly table: string;
  readonly rows: number;
  readonly class: TableClass;

  // The importer that claims an imported table.
  readonly importer?: string;

  // The v1 feature of a table v2 doesn't import.
  readonly feature?: string;
  readonly reason?: string;
}

export interface TableInventory {
  readonly entries: readonly TableEntry[];
  readonly refusals: readonly Refusal[];
}

// Puts every source table in exactly one class, or refuses: a table claimed twice, a table of a
// feature v2 has that no importer claims, and a table v1 never had. Nothing with rows is left out.
export function collectTableInventory(
  tableRowCounts: ReadonlyMap<string, number>,
  importers: ReadonlyMap<string, readonly string[]>,
  catalog: ReadonlyMap<string, V1TableHome>,
): TableInventory {
  const owners = new Map<string, string[]>();

  for (const [importer, tables] of importers) {
    for (const table of tables) {
      owners.set(table, [...(owners.get(table) ?? []), importer]);
    }
  }

  const entries: TableEntry[] = [];
  const unported: string[] = [];
  const unknown: string[] = [];

  for (const [table, rows] of [...tableRowCounts].toSorted(([left], [right]) =>
    left.localeCompare(right),
  )) {
    const claimedBy = owners.get(table);
    const home = catalog.get(table);

    if (claimedBy !== undefined) {
      entries.push({ table, rows, class: 'imported', importer: claimedBy.join(' and ') });
    } else if (home === undefined) {
      unknown.push(`${table} (${String(rows)} rows)`);
    } else if (home.kind === 'derived') {
      entries.push({ table, rows, class: 'derived', reason: home.reason });
    } else if (rows === 0) {
      entries.push({ table, rows, class: 'empty' });
    } else if (home.kind === 'feature') {
      unported.push(`${table} (${String(rows)} rows, ${home.feature})`);
    } else if (home.kind === 'lapsed') {
      entries.push({ table, rows, class: 'lapsed', reason: home.reason });
    } else if (home.kind === 'not-supported') {
      entries.push({
        table,
        rows,
        class: 'not-supported',
        feature: home.feature,
        reason: home.reason,
      });
    } else {
      entries.push({ table, rows, class: home.kind, feature: home.feature });
    }
  }

  const twice = [...owners].filter(([, names]) => names.length > 1);
  const refusals: Refusal[] = [];

  if (twice.length > 0) {
    refusals.push({
      code: 'table-claimed-twice',
      detail: twice.map(([table, names]) => `${table} by ${names.join(' and ')}`).join('; '),
    });
  }

  if (unported.length > 0) {
    refusals.push({
      code: 'table-unported',
      detail: `v2 has the feature, but no importer in this release carries ${unported.join(', ')}; import with a release whose importer claims it, so nothing is lost`,
    });
  }

  if (unknown.length > 0) {
    refusals.push({
      code: 'table-unknown',
      detail: `v1 at schema version 133 has no table ${unknown.join(', ')}; import only a source the supported v1 release wrote`,
    });
  }

  return { entries, refusals };
}
