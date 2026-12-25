import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1NotebookRecord, V1NotebookSource, V1Sealed } from './types';

// Reads every v1 row the notebook importer accounts for from the stopped source's private copy. A
// sealed record's content stays unchecked: only the staged history holds it opened. A notebook
// table the source lacks reads as empty, as v1 creates them only once the notebook is used.
export function readV1NotebookSource(source: V1Source): V1NotebookSource {
  const present = new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((row) => readText(row, 'name')),
  );

  const readRows = (table: string, text: string) => (present.has(table) ? source.all(text) : []);

  const records: V1NotebookRecord[] = source
    .all(
      `SELECT sequence, recorded_at, kind, content_source, payload, key_id FROM records
       WHERE kind LIKE 'notebook.%' ORDER BY sequence`,
    )
    .map((row) => ({
      sequence: readInteger(row, 'sequence'),
      recorded_at: readInteger(row, 'recorded_at'),
      kind: readText(row, 'kind'),
      content_source: readOptionalText(row, 'content_source'),
      payload: readText(row, 'payload'),
      sealed: pickUncheckedSealed(readOptionalText(row, 'key_id')),
    }));

  const head = source.get('SELECT coalesce(max(sequence), 0) AS sequence FROM records');

  return {
    notes: readRows(
      'notebook_notes',
      `SELECT note_id, short_id, state, version, text_seq, is_private, read_at, owner_opened_at,
         retired_at, retire_at FROM notebook_notes ORDER BY created_at, note_id`,
    ).map((row) => ({
      note_id: readText(row, 'note_id'),
      short_id: readText(row, 'short_id'),
      state: readText(row, 'state'),
      version: readInteger(row, 'version'),
      text_seq: readInteger(row, 'text_seq'),
      is_private: readInteger(row, 'is_private'),
      read_at: readOptionalInteger(row, 'read_at'),
      owner_opened_at: readOptionalInteger(row, 'owner_opened_at'),
      retired_at: readOptionalInteger(row, 'retired_at'),
      retire_at: readOptionalInteger(row, 'retire_at'),
    })),
    versions: readRows(
      'notebook_versions',
      'SELECT note_id, version, seq, model FROM notebook_versions ORDER BY note_id, version',
    ).map((row) => ({
      note_id: readText(row, 'note_id'),
      version: readInteger(row, 'version'),
      seq: readInteger(row, 'seq'),
      model: readText(row, 'model'),
    })),
    links: readRows(
      'notebook_links',
      `SELECT from_note_id, from_item, target_kind, target_id, type, reason_seq, created_at
         FROM notebook_links ORDER BY created_at, link_key`,
    ).map((row) => ({
      from_note_id: readText(row, 'from_note_id'),
      from_item: readInteger(row, 'from_item'),
      target_kind: readText(row, 'target_kind'),
      target_id: readText(row, 'target_id'),
      type: readText(row, 'type'),
      reason_seq: readOptionalInteger(row, 'reason_seq'),
      created_at: readInteger(row, 'created_at'),
    })),
    records,
    headSequence: readInteger(head, 'sequence'),
  };
}

function readText(row: unknown, column: string): string {
  const value = readValue(row, column);

  if (typeof value !== 'string') {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not text`);
  }

  return value;
}

// The source checks pin the v1 schema, whose strict tables hold these types, so a value of another
// type is a broken source and throws before any write.
function readValue(row: unknown, column: string): unknown {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    throw new TypeError(`a v1 row lacks the column ${column}`);
  }

  return Object.entries(row).find(([key]) => key === column)?.[1];
}

function readInteger(row: unknown, column: string): number {
  const value = readValue(row, column);
  const number = typeof value === 'bigint' ? Number(value) : value;

  if (typeof number !== 'number' || !Number.isSafeInteger(number)) {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not a whole number`);
  }

  return number;
}

function readOptionalText(row: unknown, column: string): string | null {
  return readValue(row, column) === null ? null : readText(row, column);
}

function pickUncheckedSealed(keyID: string | null): V1Sealed {
  return keyID === null ? { kind: 'unsealed' } : { kind: 'unchecked' };
}

function readOptionalInteger(row: unknown, column: string): number | null {
  return readValue(row, column) === null ? null : readInteger(row, column);
}
