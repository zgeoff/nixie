import type { V1RuleSource } from '../types.ts';

// The statements that build v1's rule tables, with only the columns the import reads, and fill
// them from plain v1 data.
export function buildV1RuleSQL(source: V1RuleSource): readonly string[] {
  return [
    'CREATE TABLE rules (rule_id TEXT PRIMARY KEY, rule_hash TEXT, origin TEXT)',
    `CREATE TABLE runtime_rules (change_id TEXT PRIMARY KEY, rule_id TEXT, rule_hash TEXT, state TEXT,
      changed_by TEXT, reason TEXT, changed_at INTEGER)`,
    'CREATE TABLE rule_versions (rule_hash TEXT PRIMARY KEY, rule TEXT)',
    'CREATE TABLE definition_rules (rule_id TEXT PRIMARY KEY, path TEXT)',
    'CREATE TABLE rule_revisions (row_id INTEGER PRIMARY KEY)',
    'CREATE TABLE snapshot_rules (row_id INTEGER PRIMARY KEY)',
    'CREATE TABLE seeded_rules (row_id INTEGER PRIMARY KEY)',
    'CREATE TABLE rule_fires (row_id INTEGER PRIMARY KEY)',
    'CREATE TABLE closed_rule_proposals (proposal_hash TEXT PRIMARY KEY) STRICT',
    `CREATE TABLE suggested_rule_answers (proposal_id TEXT PRIMARY KEY, group_hash TEXT NOT NULL,
      answer TEXT NOT NULL CHECK (answer IN ('approved', 'declined')), answered_at INTEGER NOT NULL,
      answered_sequence INTEGER NOT NULL) STRICT`,
    'CREATE TABLE suggested_rule_checks (group_hash TEXT PRIMARY KEY, checked_sequence INTEGER NOT NULL) STRICT',
    `CREATE TABLE suggested_rule_groups (group_hash TEXT PRIMARY KEY, quiet_until INTEGER,
      proposal_id TEXT, lapsed_at INTEGER) STRICT`,
    ...source.rules.map(
      (row) =>
        `INSERT INTO rules VALUES (${renderText(row.rule_id)}, ${renderText(row.rule_hash)}, ${renderText(row.origin)})`,
    ),
    ...source.changes.map(
      (row) =>
        `INSERT INTO runtime_rules VALUES (${[row.change_id, row.rule_id, row.rule_hash, row.state, row.changed_by, row.reason].map((value) => renderText(value)).join(', ')}, ${String(row.changed_at)})`,
    ),
    ...source.versions.map(
      (row) =>
        `INSERT INTO rule_versions VALUES (${renderText(row.rule_hash)}, ${renderText(row.rule)})`,
    ),
    ...source.folderRules.map(
      (row) =>
        `INSERT INTO definition_rules VALUES (${renderText(row.rule_id)}, ${renderText(row.path)})`,
    ),
    ...(['rule_revisions', 'snapshot_rules', 'seeded_rules', 'rule_fires'] as const).flatMap(
      (table) =>
        Array.from(
          { length: source.historyRows[table] },
          () => `INSERT INTO ${table} DEFAULT VALUES`,
        ),
    ),
    ...collectSuggestionRows(source),
  ];
}

function renderText(value: string | null): string {
  return value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`;
}

// Rows shaped as v1 wrote them: each proposal and group by a made-up hash, each answer to a
// suggestion approved or declined in turn.
function collectSuggestionRows(source: V1RuleSource): readonly string[] {
  const rows = source.historyRows;

  return [
    ...Array.from(
      { length: rows.closed_rule_proposals },
      (_, index) => `INSERT INTO closed_rule_proposals VALUES (${renderHash('proposal', index)})`,
    ),
    ...Array.from(
      { length: rows.suggested_rule_answers },
      (_, index) =>
        `INSERT INTO suggested_rule_answers VALUES (${renderHash('suggestion', index)}, ${renderHash('group', index)}, '${index % 2 === 0 ? 'approved' : 'declined'}', ${String(Date.UTC(2026, 10, 2) + index * 60_000)}, ${String(100 + index)})`,
    ),
    ...Array.from(
      { length: rows.suggested_rule_checks },
      (_, index) =>
        `INSERT INTO suggested_rule_checks VALUES (${renderHash('group', index)}, ${String(200 + index)})`,
    ),
    ...Array.from(
      { length: rows.suggested_rule_groups },
      (_, index) =>
        `INSERT INTO suggested_rule_groups VALUES (${renderHash('group', index)}, NULL, ${renderHash('suggestion', index)}, NULL)`,
    ),
  ];
}

function renderHash(kind: string, index: number): string {
  return renderText(`${kind}-${String(index + 1).padStart(4, '0')}`);
}
