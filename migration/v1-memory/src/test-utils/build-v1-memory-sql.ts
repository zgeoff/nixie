import type { V1ItemRow, V1KeyRow, V1LabelRow, V1VersionRow } from '../types.ts';

export interface V1MemoryTables {
  readonly items: readonly V1ItemRow[];
  readonly versions: readonly (V1VersionRow & { readonly sealed: string })[];
  readonly labels: readonly (V1LabelRow & { readonly sealed: string })[];
  readonly keys: readonly V1KeyRow[];
}

// v1's memory tables, as the pinned v1 schema stores them, with the columns the importer reads.
const v1MemoryTables = [
  `CREATE TABLE memory_items (item_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER,
    is_pinned INTEGER, subject TEXT, until INTEGER, created_sequence INTEGER)`,
  `CREATE TABLE memory_versions (item_id TEXT, version INTEGER, change TEXT, state TEXT, sealed TEXT,
    evidence TEXT, intent_evidence TEXT, origin TEXT, source TEXT, model TEXT, sequence INTEGER,
    recorded_at INTEGER, until INTEGER, sources TEXT)`,
  `CREATE TABLE memory_labels (item_id TEXT, revision INTEGER, version INTEGER, sealed TEXT,
    sequence INTEGER, recorded_at INTEGER)`,
  `CREATE TABLE memory_item_keys (key_id TEXT PRIMARY KEY, item_id TEXT, kind TEXT, version INTEGER,
    sealed_evidence_quote TEXT, sealed_intent_quote TEXT, from_sequence INTEGER,
    removed_sequence INTEGER)`,
  'CREATE TABLE memory_evidence_purges (item_id TEXT, purged_sequence INTEGER, bridge_version INTEGER)',
  'CREATE TABLE memory_proposals (proposal_id TEXT, resolved_sequence INTEGER)',
  'CREATE TABLE memory_proposal_merges (merge_id TEXT)',
  'CREATE TABLE memory_notice_entries (entry_key TEXT)',
  'CREATE TABLE memory_change_notices (entry_key TEXT)',
  'CREATE TABLE memory_forgotten_evidence (evidence_key TEXT)',
];

// The SQL that creates v1's memory tables and writes the given rows, for a v1 test source's
// extraSQL. Memory records, such as pins, go in the source's records.
export function buildV1MemorySQL(tables: V1MemoryTables): string[] {
  return [
    ...v1MemoryTables,
    ...tables.items.map((item, index) =>
      buildInsert('memory_items', [
        item.item_id,
        item.short_id,
        item.state,
        item.version,
        item.is_pinned,
        item.subject,
        item.until,
        index,
      ]),
    ),
    ...tables.versions.map((row) =>
      buildInsert('memory_versions', [
        row.item_id,
        row.version,
        row.change,
        row.state,
        row.sealed,
        row.evidence,
        row.intent_evidence,
        row.origin,
        row.source,
        row.model,
        row.sequence,
        row.recorded_at,
        row.until,
        row.sources,
      ]),
    ),
    ...tables.labels.map((row) =>
      buildInsert('memory_labels', [
        row.item_id,
        row.revision,
        row.version,
        row.sealed,
        row.sequence,
        row.recorded_at,
      ]),
    ),
    ...tables.keys.map((row) =>
      buildInsert('memory_item_keys', [
        row.key_id,
        row.item_id,
        row.kind,
        row.version,
        row.sealed_evidence_quote,
        row.sealed_intent_quote,
        row.from_sequence,
        row.removed_sequence,
      ]),
    ),
  ];
}

function buildInsert(table: string, values: readonly (string | number | null)[]): string {
  return `INSERT INTO ${table} VALUES (${values.map((value) => toSQLValue(value)).join(', ')})`;
}

function toSQLValue(value: string | number | null): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
