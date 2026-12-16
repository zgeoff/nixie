import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { ChangeRow, MemoryChange, Provenance } from '../types.ts';

const changes: readonly MemoryChange[] = [
  'remembered',
  'edited',
  'retired',
  'restored',
  'pinned',
  'unpinned',
];

const provenances: readonly Provenance[] = ['owner', 'untrusted'];

// The schema's checks guarantee each column's values, so a row that fails here is a bug.
export function parseChangeRow(row: SqlRow): ChangeRow {
  const change = changes.find((candidate) => candidate === row['change']);
  const provenance = provenances.find((candidate) => candidate === row['provenance']) ?? null;
  const eventID = row['event_id'];
  const itemID = row['item_id'];
  const actorID = row['actor_id'];
  const undoesEventID = row['undoes_event_id'];

  invariant(change !== undefined, 'memory_changes holds an unknown change');
  invariant(typeof eventID === 'string' && typeof itemID === 'string');
  invariant(typeof actorID === 'string');
  invariant(undoesEventID === null || typeof undoesEventID === 'string');

  return {
    eventID,
    itemID,
    seq: toNumber(row['seq']),
    change,
    version: toNumber(row['version']),
    atMs: toNumber(row['at_ms']),
    actorID,
    provenance,
    isNotice: toNumber(row['is_notice']) === 1,
    undoesEventID,
  };
}

// The store hands back integers as bigint.
function toNumber(value: unknown): number {
  invariant(typeof value === 'number' || typeof value === 'bigint', 'expected an integer column');

  return Number(value);
}
