import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { MEMORY_SUBJECTS } from '../constants.ts';
import type { ItemRow, MemoryState, MemorySubject, Provenance } from '../types.ts';

const states: readonly MemoryState[] = ['active', 'retired', 'forgotten'];
const provenances: readonly Provenance[] = ['owner', 'untrusted'];

// The schema's checks guarantee each column's values, so a row that fails here is a bug.
export function parseItemRow(row: SqlRow): ItemRow {
  const state = states.find((candidate) => candidate === row['state']);
  const subject = MEMORY_SUBJECTS.find((candidate) => candidate === row['subject']) ?? null;
  const provenance = provenances.find((candidate) => candidate === row['provenance']) ?? null;
  const itemID = row['item_id'];
  const shortID = row['short_id'];
  const contentEventID = row['content_event_id'];

  invariant(state !== undefined && typeof itemID === 'string' && typeof shortID === 'string');
  invariant(contentEventID === null || typeof contentEventID === 'string');

  return {
    itemID,
    shortID,
    state,
    version: toNumber(row['version']),
    contentEventID,
    subject: subject satisfies MemorySubject | null,
    provenance,
    isPinned: toNumber(row['is_pinned']) === 1,
    untilMs: row['until_ms'] === null ? null : toNumber(row['until_ms']),
    createdAtMs: toNumber(row['created_at_ms']),
    editedAtMs: toNumber(row['edited_at_ms']),
  };
}

// The store hands back integers as bigint.
function toNumber(value: unknown): number {
  invariant(typeof value === 'number' || typeof value === 'bigint', 'expected an integer column');

  return Number(value);
}
