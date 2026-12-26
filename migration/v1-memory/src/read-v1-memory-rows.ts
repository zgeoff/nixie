import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1KeyRow, V1MemoryRecord, V1MemoryRows } from './types.ts';

// The memory records whose plain payload moves an item's pin or subject.
const markKinds = [
  'memory.pinned',
  'memory.self_noted',
  'memory.shared_noted',
  'memory.subject_changed',
  'memory.labelled',
];

// Reads every v1 row the memory importer accounts for from the stopped source's private copy. No
// value opens here.
export function readV1MemoryRows(source: V1Source): V1MemoryRows {
  const versions = source
    .all(
      `SELECT item_id, version, change, state, sealed, evidence, intent_evidence, origin, source,
         model, sequence, recorded_at, until, sources FROM memory_versions ORDER BY item_id, version`,
    )
    .map((row) => ({
      item_id: readText(row, 'item_id'),
      version: readInteger(row, 'version'),
      change: readText(row, 'change'),
      state: readText(row, 'state'),
      sealed: readText(row, 'sealed'),
      evidence: readOptionalText(row, 'evidence'),
      intent_evidence: readOptionalText(row, 'intent_evidence'),
      origin: readText(row, 'origin'),
      source: readText(row, 'source'),
      model: readOptionalText(row, 'model'),
      sequence: readInteger(row, 'sequence'),
      recorded_at: readInteger(row, 'recorded_at'),
      until: readOptionalInteger(row, 'until'),
      sources: readOptionalText(row, 'sources'),
    }));

  const quotedSequences = [
    ...new Set(
      versions.flatMap((row) =>
        [row.evidence, row.intent_evidence].flatMap((column) =>
          column === null ? [] : [readRecordSequence(column)],
        ),
      ),
    ),
  ];

  return {
    items: source
      .all(
        'SELECT item_id, short_id, state, version, is_pinned, subject, until FROM memory_items ORDER BY created_sequence',
      )
      .map((row) => ({
        item_id: readText(row, 'item_id'),
        short_id: readOptionalText(row, 'short_id'),
        state: readText(row, 'state'),
        version: readInteger(row, 'version'),
        is_pinned: readInteger(row, 'is_pinned'),
        subject: readOptionalText(row, 'subject'),
        until: readOptionalInteger(row, 'until'),
      })),
    versions,
    labels: source
      .all(
        'SELECT item_id, revision, version, sealed, sequence, recorded_at FROM memory_labels ORDER BY sequence',
      )
      .map((row) => ({
        item_id: readText(row, 'item_id'),
        revision: readInteger(row, 'revision'),
        version: readInteger(row, 'version'),
        sealed: readText(row, 'sealed'),
        sequence: readInteger(row, 'sequence'),
        recorded_at: readInteger(row, 'recorded_at'),
      })),
    records: source
      .all(
        `SELECT sequence, recorded_at, kind, payload FROM records
           WHERE kind IN (${markKinds.map(() => '?').join(', ')}) ORDER BY sequence`,
        ...markKinds,
      )
      .map((row): V1MemoryRecord => ({
        sequence: readInteger(row, 'sequence'),
        recorded_at: readInteger(row, 'recorded_at'),
        kind: readText(row, 'kind'),
        payload: readText(row, 'payload'),
      })),
    keys: source.all('SELECT * FROM memory_item_keys').map((row): V1KeyRow => ({
      key_id: readText(row, 'key_id'),
      item_id: readText(row, 'item_id'),
      kind: readText(row, 'kind'),
      version: readOptionalInteger(row, 'version'),
      sealed_evidence_quote: readOptionalText(row, 'sealed_evidence_quote'),
      sealed_intent_quote: readOptionalText(row, 'sealed_intent_quote'),
      from_sequence: readInteger(row, 'from_sequence'),
      removed_sequence: readOptionalInteger(row, 'removed_sequence'),
    })),
    openProposals: readInteger(
      source.get('SELECT count(*) AS open FROM memory_proposals WHERE resolved_sequence IS NULL'),
      'open',
    ),
    purgingItemIDs: new Set(
      source
        .all('SELECT DISTINCT item_id FROM memory_evidence_purges WHERE purged_sequence IS NULL')
        .map((row) => readText(row, 'item_id')),
    ),
    bridges: new Set(
      source
        .all(
          'SELECT item_id, bridge_version FROM memory_evidence_purges WHERE purged_sequence IS NOT NULL AND bridge_version IS NOT NULL',
        )
        .map((row) => `${readText(row, 'item_id')}/${String(readInteger(row, 'bridge_version'))}`),
    ),
    quotedKeyIDs: new Map(
      quotedSequences.map((sequence) => [
        sequence,
        readOptionalText(
          source.get('SELECT key_id FROM records WHERE sequence = ?', sequence) ?? { key_id: null },
          'key_id',
        ),
      ]),
    ),
    forgettingSequences: readForgettingSequences(source, quotedSequences),
  };
}

function readText(row: unknown, field: string): string {
  const value = readField(row, field);

  if (typeof value !== 'string') {
    throw new TypeError(`v1 memory column ${field} is not text`);
  }

  return value;
}

function readField(row: unknown, field: string): unknown {
  if (typeof row !== 'object' || row === null || !(field in row)) {
    throw new Error(`a v1 memory row has no ${field}`);
  }

  return Reflect.get(row, field);
}

function readInteger(row: unknown, field: string): number {
  const value = readField(row, field);

  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new TypeError(`v1 memory column ${field} is not a whole number`);
  }

  return value;
}

function readOptionalText(row: unknown, field: string): string | null {
  const value = readField(row, field);

  return value === null ? null : readText(row, field);
}

function readOptionalInteger(row: unknown, field: string): number | null {
  const value = readField(row, field);

  return value === null ? null : readInteger(row, field);
}

function readRecordSequence(column: string): number {
  const value: unknown = JSON.parse(column);

  if (
    typeof value !== 'object' ||
    value === null ||
    !('recordSequence' in value) ||
    typeof value.recordSequence !== 'number'
  ) {
    throw new Error(`v1 version evidence names no record: ${column}`);
  }

  return value.recordSequence;
}

// v1 names a forgotten record by the record.forget_started that began it, or by the erasure.started
// of the record kind that replaced it.
function readForgettingSequences(source: V1Source, sequences: readonly number[]): Set<number> {
  const wanted = new Set(sequences);

  const started = source
    .all(
      "SELECT json_extract(payload, '$.recordSequence') AS sequence FROM records WHERE kind = 'record.forget_started'",
    )
    .map((row) => readInteger(row, 'sequence'));

  const erasures = source
    .all(
      `SELECT json_extract(payload, '$.targetID') AS sequence FROM records
         WHERE kind = 'erasure.started' AND json_extract(payload, '$.kind') = 'record'`,
    )
    .map((row) => Number(readText(row, 'sequence')));

  return new Set([...started, ...erasures].filter((sequence) => wanted.has(sequence)));
}
