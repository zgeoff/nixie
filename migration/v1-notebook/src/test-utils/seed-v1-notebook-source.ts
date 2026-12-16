import type { Store } from '@heynixie/storage';
import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1NotebookSource } from '../types';

const v1Tables = [
  `CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER,
    text_seq INTEGER, is_private INTEGER, read_at INTEGER, owner_opened_at INTEGER, retired_at INTEGER,
    retire_at INTEGER, created_at INTEGER)`,
  'CREATE TABLE notebook_versions (note_id TEXT, version INTEGER, seq INTEGER)',
  `CREATE TABLE notebook_links (link_key TEXT PRIMARY KEY, from_note_id TEXT, from_item INTEGER,
    target_kind TEXT, target_id TEXT, type TEXT, reason_seq INTEGER, created_at INTEGER)`,
  `CREATE TABLE records (sequence INTEGER PRIMARY KEY, recorded_at INTEGER, kind TEXT,
    content_source TEXT, payload TEXT, key_id TEXT)`,
];

// A v1-shaped database holding the notebook tables and records, behind the same read-only surface
// the general importer hands over. A record that v1 sealed has a key ID; its content lives only in
// the staged history a test imports beside it.
export function seedV1NotebookSource(store: Store, data: V1NotebookSource): V1Source {
  store.transaction((sql) => {
    for (const statement of v1Tables) {
      sql.run(statement);
    }

    for (const [index, row] of data.notes.entries()) {
      sql.run(
        'INSERT INTO notebook_notes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        row.note_id,
        row.short_id,
        row.state,
        row.version,
        row.text_seq,
        row.is_private,
        row.read_at,
        row.owner_opened_at,
        row.retired_at,
        row.retire_at,
        index,
      );
    }

    for (const row of data.versions) {
      sql.run('INSERT INTO notebook_versions VALUES (?, ?, ?)', row.note_id, row.version, row.seq);
    }

    for (const [index, row] of data.links.entries()) {
      sql.run(
        'INSERT INTO notebook_links VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        `link-${index}`,
        row.from_note_id,
        row.from_item,
        row.target_kind,
        row.target_id,
        row.type,
        row.reason_seq,
        row.created_at,
      );
    }

    for (const record of data.records) {
      const keyID = record.sealed.kind === 'unsealed' ? null : `key-${record.sequence}`;

      sql.run(
        'INSERT INTO records VALUES (?, ?, ?, ?, ?, ?)',
        record.sequence,
        record.recorded_at,
        record.kind,
        record.content_source,
        record.payload,
        keyID,
      );
    }

    for (let sequence = 1; sequence <= data.headSequence; sequence += 1) {
      sql.run(
        "INSERT OR IGNORE INTO records VALUES (?, 0, 'conversation.received', NULL, '{}', NULL)",
        sequence,
      );
    }
  });

  return {
    head: {
      recordedAtMs: Math.max(0, ...data.records.map((record) => record.recorded_at)),
    },
    all: (text, ...params) => store.transaction((sql) => sql.all(text, ...params)),
    get: (text, ...params) => store.transaction((sql) => sql.get(text, ...params)),
    openSealed: () => Promise.resolve({ kind: 'missing' }),
  };
}
