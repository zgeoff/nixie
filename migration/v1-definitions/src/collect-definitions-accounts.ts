import type { TableAccount } from '@heynixie/v1-import/extension';

// What became of each claimed table's rows: the written skills the import holds are imported, and
// every other row is skipped, since the import converts the definitions folder in their place.
export function collectDefinitionsAccounts(
  tableRowCounts: ReadonlyMap<string, number>,
  importedSkills: number,
): Readonly<Record<string, TableAccount>> {
  return Object.fromEntries(
    [...tableRowCounts].map(([table, rows]) => {
      const imported = table === 'written_skills' ? importedSkills : 0;

      return [
        table,
        { kind: 'rows', imported, skipped: rows - imported, pending: 0, unrepresentable: 0 },
      ];
    }),
  );
}
