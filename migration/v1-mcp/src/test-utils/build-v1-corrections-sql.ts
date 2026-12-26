// The SQL that gives a v1 database one seed of its definitions for each set of corrections, the oldest
// first, with only the columns that the import reads.
export function buildV1CorrectionsSQL(corrections: readonly unknown[]): readonly string[] {
  return [
    'create table definition_snapshots (snapshot_hash text primary key, form text not null)',
    'create table definition_seeds (seed integer primary key, snapshot_hash text not null)',
    ...corrections.flatMap((mcp, index) => {
      const form = JSON.stringify({ mcp }).replaceAll("'", "''");
      const seed = String(index + 1);

      return [
        `insert into definition_snapshots values ('snapshot-${seed}', '${form}')`,
        `insert into definition_seeds values (${seed}, 'snapshot-${seed}')`,
      ];
    }),
  ];
}
