import type { Store } from '@heynixie/storage';
import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1MemoryRows } from '../types.ts';

const v1Tables = [
  `CREATE TABLE memory_items (item_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER,
    is_pinned INTEGER, subject TEXT, until INTEGER, created_sequence INTEGER)`,
  `CREATE TABLE memory_versions (item_id TEXT, version INTEGER, change TEXT, state TEXT, sealed TEXT,
    evidence TEXT, intent_evidence TEXT, origin TEXT, source TEXT, sequence INTEGER,
    recorded_at INTEGER, until INTEGER, sources TEXT)`,
  `CREATE TABLE memory_labels (item_id TEXT, revision INTEGER, version INTEGER, sealed TEXT,
    sequence INTEGER, recorded_at INTEGER)`,
  `CREATE TABLE memory_item_keys (key_id TEXT PRIMARY KEY, item_id TEXT, kind TEXT, version INTEGER,
    sealed_evidence_quote TEXT, sealed_intent_quote TEXT, from_sequence INTEGER,
    removed_sequence INTEGER)`,
  'CREATE TABLE memory_evidence_purges (item_id TEXT, purged_sequence INTEGER)',
  'CREATE TABLE memory_proposals (proposal_id TEXT, resolved_sequence INTEGER)',
  'CREATE TABLE memory_proposal_merges (merge_id TEXT)',
  'CREATE TABLE memory_notice_entries (entry_key TEXT)',
  'CREATE TABLE memory_change_notices (entry_key TEXT)',
  'CREATE TABLE memory_forgotten_evidence (evidence_key TEXT)',
  `CREATE TABLE records (sequence INTEGER PRIMARY KEY, recorded_at INTEGER, kind TEXT,
    payload TEXT, key_id TEXT)`,
];

// A v1-shaped database holding the memory tables and the records the importer reads, behind the
// same read-only surface the general importer hands over.
export function seedV1MemorySource(
  store: Store,
  openSealed: V1Source['openSealed'],
  rows: Omit<
    V1MemoryRows,
    'quotedKeyIDs' | 'forgettingSequences' | 'purgingItemIDs' | 'openProposals'
  >,
): V1Source {
  store.transaction((sql) => {
    for (const statement of v1Tables) {
      sql.run(statement);
    }

    for (const [index, item] of rows.items.entries()) {
      sql.run(
        'INSERT INTO memory_items VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        item.item_id,
        item.short_id,
        item.state,
        item.version,
        item.is_pinned,
        item.subject,
        item.until,
        index,
      );
    }

    for (const row of rows.versions) {
      sql.run(
        'INSERT INTO memory_versions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        row.item_id,
        row.version,
        row.change,
        row.state,
        row.sealed,
        row.evidence,
        row.intent_evidence,
        row.origin,
        row.source,
        row.sequence,
        row.recorded_at,
        row.until,
        row.sources,
      );
    }

    for (const row of rows.labels) {
      sql.run(
        'INSERT INTO memory_labels VALUES (?, ?, ?, ?, ?, ?)',
        row.item_id,
        row.revision,
        row.version,
        row.sealed,
        row.sequence,
        row.recorded_at,
      );
    }

    for (const row of rows.keys) {
      sql.run(
        'INSERT INTO memory_item_keys VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        row.key_id,
        row.item_id,
        row.kind,
        row.version,
        row.sealed_evidence_quote,
        row.sealed_intent_quote,
        row.from_sequence,
        row.removed_sequence,
      );
    }

    for (const record of rows.records) {
      sql.run(
        'INSERT INTO records VALUES (?, ?, ?, ?, NULL)',
        record.sequence,
        record.recorded_at,
        record.kind,
        record.payload,
      );
    }
  });

  return {
    head: { recordedAtMs: Math.max(0, ...rows.records.map((record) => record.recorded_at)) },
    all: (text, ...params) => store.transaction((sql) => sql.all(text, ...params)),
    get: (text, ...params) => store.transaction((sql) => sql.get(text, ...params)),
    openSealed,
  };
}
