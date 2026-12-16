import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

// One staged event about a note, as the verify step reads it back from the log.
export interface StagedNoteEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly origin: string;
  readonly references: unknown;
  readonly open: unknown;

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
    const wanted = expected
      .filter((record) => record.subject.id === noteID)
      .map((record) => formatEvent(toStagedShape(record)));

    const found = (staged.get(noteID) ?? []).map((event) => formatEvent(event));

    if (wanted.join('\n') !== found.join('\n')) {
      mismatches.push({
        what: `note ${noteID}`,
        detail: `the staged log holds [${found.length} events] that differ from the ${wanted.length} the v1 notebook needs`,
      });
    }
  }

  return mismatches;
}

function formatEvent(event: StagedNoteEvent): string {
  return JSON.stringify([
    event.kind,
    event.atMs,
    event.actorID,
    event.origin,
    event.references,
    event.open,
    event.payload,
  ]);
}

function toStagedShape(record: ImportRecord): StagedNoteEvent {
  return {
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    origin: 'imported',
    references: record.references ?? [],
    open: record.open ?? null,
    payload: record.content.kind === 'present' ? record.content.payload : null,
  };
}
