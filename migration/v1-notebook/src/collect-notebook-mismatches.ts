import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

// One staged event about a note, as the verify step reads it back from the log.
export interface StagedNoteEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly origin: string;
  readonly shortID: string | null;
  readonly references: unknown;
  readonly clear: unknown;

  // null once erased
  readonly payload: unknown;
}

// Compares, note by note, the events the plan says to import with the events the staged log holds,
// in order, ignoring only the fresh event IDs.
export function collectNotebookMismatches(
  expected: readonly ImportRecord[],
  staged: ReadonlyMap<string, readonly StagedNoteEvent[]>,
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  const noteIDs = [...new Set(expected.map((record) => record.subject.id))];

  for (const noteID of noteIDs) {
    const records = expected.filter((record) => record.subject.id === noteID);

    // Every envelope of a subject carries the short ID its first event gave it.
    const shortID = records.find((record) => record.shortID !== undefined)?.shortID ?? null;
    const wanted = records.map((record) => toStagedShape(record, shortID));
    const found = staged.get(noteID) ?? [];
    const differing = collectDifferingFields(wanted, found);

    if (differing !== null) {
      mismatches.push({
        what: `note ${noteID}`,
        detail: `the staged log holds ${found.length} events where the v1 notebook needs ${wanted.length}; event ${differing.position} differs in ${differing.fields.join(', ')}`,
      });
    }
  }

  return mismatches;
}

function toStagedShape(record: ImportRecord, shortID: string | null): StagedNoteEvent {
  return {
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    origin: 'imported',
    shortID,
    references: record.references ?? [],
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  };
}

const COMPARED_FIELDS = [
  'kind',
  'atMs',
  'actorID',
  'origin',
  'shortID',
  'references',
  'clear',
  'payload',
] as const;

// The first event, counted from 1, whose fields differ, and the names of those fields. It names no
// value, so a report never shows a note's words.
function collectDifferingFields(
  wanted: readonly StagedNoteEvent[],
  found: readonly StagedNoteEvent[],
): { readonly position: number; readonly fields: readonly string[] } | null {
  for (let index = 0; index < Math.max(wanted.length, found.length); index += 1) {
    const left = wanted[index];
    const right = found[index];

    if (left === undefined || right === undefined) {
      return { position: index + 1, fields: ['presence'] };
    }

    const fields = COMPARED_FIELDS.filter(
      (field) => JSON.stringify(left[field]) !== JSON.stringify(right[field]),
    );

    if (fields.length > 0) {
      return { position: index + 1, fields };
    }
  }

  return null;
}
