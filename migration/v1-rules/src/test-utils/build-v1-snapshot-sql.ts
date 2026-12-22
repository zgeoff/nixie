// The statements that build v1's definitions seed and snapshot tables, with only the columns the
// rules and definitions imports read, holding one seeded snapshot whose tools have the given effects.
// The definitions import refuses a folder that doesn't hash to the content hash.
export function buildV1SnapshotSQL(
  toolEffects: ReadonlyMap<string, readonly string[]>,
  contentHash = 'content-in-force',
): readonly string[] {
  const tools = [...toolEffects].map(([name, effects]) => ({ name, effects }));
  const form = JSON.stringify({ policy: { tools } }).replaceAll("'", "''");

  return [
    'CREATE TABLE definition_snapshots (snapshot_hash TEXT PRIMARY KEY, form TEXT NOT NULL)',
    `CREATE TABLE definition_seeds (seed INTEGER PRIMARY KEY, snapshot_hash TEXT NOT NULL,
      source_kind TEXT NOT NULL, revision TEXT NOT NULL, content_hash TEXT NOT NULL)`,
    `INSERT INTO definition_snapshots VALUES ('snapshot-old', '{"policy":{"tools":[]}}')`,
    `INSERT INTO definition_snapshots VALUES ('snapshot-in-force', '${form}')`,
    "INSERT INTO definition_seeds VALUES (1, 'snapshot-old', 'git', 'r1', 'content-old')",
    `INSERT INTO definition_seeds VALUES (2, 'snapshot-in-force', 'git', 'r2', '${contentHash}')`,
  ];
}
