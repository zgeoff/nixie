export interface V1RuleSeeds {
  // each rule in force, in the fields of v1's rules file, with its ID
  readonly inForce?: readonly Readonly<{ id: string } & Record<string, unknown>>[];

  // the IDs of rules that v1 removed
  readonly removed?: readonly string[];

  // when each rule last changed, 1 December 2026 unless told
  readonly updatedAtMs?: number;

  // how many rows each of the tables holds that the import only counts
  readonly historyRows?: number;
}

const COUNTED_TABLES = [
  'definition_rules',
  'rule_revisions',
  'snapshot_rules',
  'seeded_rules',
  'rule_fires',
  'closed_rule_proposals',
  'suggested_rule_answers',
  'suggested_rule_checks',
  'suggested_rule_groups',
] as const;

// The statements that build v1's rule tables, with only the columns that an importer reads, and
// fill them. You approved each rule in force in one change.
export function buildV1RuleSQL(seeds: V1RuleSeeds = {}): readonly string[] {
  const updatedAtMs = String(seeds.updatedAtMs ?? Date.UTC(2026, 11, 1));

  return [
    'CREATE TABLE rules (rule_id TEXT PRIMARY KEY, rule_hash TEXT, updated_at INTEGER)',
    `CREATE TABLE runtime_rules (change_id TEXT PRIMARY KEY, rule_id TEXT, rule_hash TEXT, state TEXT,
      changed_at INTEGER)`,
    'CREATE TABLE rule_versions (rule_hash TEXT PRIMARY KEY, rule TEXT)',
    ...COUNTED_TABLES.map((table) => `CREATE TABLE ${table} (row_id INTEGER PRIMARY KEY)`),
    ...(seeds.inForce ?? []).flatMap((rule) => {
      const id = renderText(rule.id);
      const hash = renderText(`hash-${rule.id}`);

      return [
        `INSERT INTO rules VALUES (${id}, ${hash}, ${updatedAtMs})`,
        `INSERT INTO runtime_rules VALUES (${renderText(`change-${rule.id}`)}, ${id}, ${hash}, 'in_force', ${updatedAtMs})`,
        `INSERT INTO rule_versions VALUES (${hash}, ${renderText(JSON.stringify(rule))})`,
      ];
    }),
    ...(seeds.removed ?? []).map(
      (id) => `INSERT INTO rules VALUES (${renderText(id)}, NULL, ${updatedAtMs})`,
    ),
    ...COUNTED_TABLES.filter((table) => table !== 'definition_rules').flatMap((table) =>
      Array.from({ length: seeds.historyRows ?? 0 }, () => `INSERT INTO ${table} DEFAULT VALUES`),
    ),
  ];
}

function renderText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
