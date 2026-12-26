import type { V1TestSourceContents } from '@heynixie/v1-import/test-utils';
import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1NotebookSource } from '../types';

const v1Tables = [
  `CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY, short_id TEXT, state TEXT, version INTEGER,
    text_seq INTEGER, is_private INTEGER, read_at INTEGER, owner_opened_at INTEGER, retired_at INTEGER,
    retire_at INTEGER, created_at INTEGER)`,
  'CREATE TABLE notebook_versions (note_id TEXT, version INTEGER, seq INTEGER, model TEXT)',
  `CREATE TABLE notebook_links (link_key TEXT PRIMARY KEY, from_note_id TEXT, from_item INTEGER,
    target_kind TEXT, target_id TEXT, type TEXT, reason_seq INTEGER, created_at INTEGER)`,
];

// The records and the notebook tables of plain v1 notebook data, as a synthetic v1 source holds
// them. A record that v1 sealed has a key ID and no content: only the staged history a test imports
// beside it holds the content. Every sequence up to the head has a record.
export function buildV1NotebookContents(data: V1NotebookSource): V1TestSourceContents {
  const bySequence = new Map(data.records.map((record) => [record.sequence, record]));

  const records = Array.from({ length: data.headSequence }, (_unused, index) => {
    const sequence = index + 1;
    const record = bySequence.get(sequence);

    return record === undefined
      ? buildV1Record({ sequence, recordedAtMs: 0, kind: 'conversation.received' })
      : buildV1Record({
          sequence,
          recordedAtMs: record.recorded_at,
          kind: record.kind,
          thread: null,
          contentSource: record.content_source,
          payload: record.payload,
          keyID: record.sealed.kind === 'unsealed' ? null : `key-${sequence}`,
        });
  });

  const rows = [
    ...data.notes.map((row, index) =>
      buildInsert('notebook_notes', [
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
      ]),
    ),
    ...data.versions.map((row) =>
      buildInsert('notebook_versions', [row.note_id, row.version, row.seq, row.model]),
    ),
    ...data.links.map((row, index) =>
      buildInsert('notebook_links', [
        `link-${index}`,
        row.from_note_id,
        row.from_item,
        row.target_kind,
        row.target_id,
        row.type,
        row.reason_seq,
        row.created_at,
      ]),
    ),
  ];

  return { records, extraSQL: [...v1Tables, ...rows] };
}

function buildInsert(table: string, values: readonly (string | number | null)[]): string {
  return `INSERT INTO ${table} VALUES (${values.map((value) => buildLiteral(value)).join(', ')})`;
}

function buildLiteral(value: string | number | null): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
