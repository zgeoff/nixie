import type { CatalogEntry } from '../types.ts';

// Every schema object a revision created, dropped or altered whose name or table falls outside the
// owner's prefix. It catches a trusted author's mistake, and does not isolate one owner's SQL.
export function collectForeignChanges(
  owner: string,
  before: readonly CatalogEntry[],
  after: readonly CatalogEntry[],
): CatalogEntry[] {
  const prefix = `${owner}_`;

  const beforeByKey = new Map(before.map((entry) => [toCatalogKey(entry), entry]));
  const afterByKey = new Map(after.map((entry) => [toCatalogKey(entry), entry]));

  const changed = [
    ...after.filter(
      (entry) => beforeByKey.get(toCatalogKey(entry))?.definition !== entry.definition,
    ),
    ...before.filter((entry) => !afterByKey.has(toCatalogKey(entry))),
  ];

  return changed.filter(
    (entry) => !entry.name.startsWith(prefix) || !entry.table.startsWith(prefix),
  );
}

function toCatalogKey(entry: CatalogEntry): string {
  return `${entry.type}:${entry.name}`;
}
