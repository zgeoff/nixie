import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

// One staged event of a subject, as the check reads it back from the log.
export interface StagedEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly references: unknown;
  readonly clear: unknown;

  // null once erased
  readonly payload: unknown;
}

// Whether the log holds the events that the import planned for one subject, in order. It names no value,
// so a report never shows a widget's words.
export function collectRecordMismatches(
  what: string,
  wanted: readonly ImportRecord[],
  staged: readonly StagedEvent[],
): Mismatch[] {
  const shapes = wanted.map((record) => ({
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    references: record.references ?? [],
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  }));

  const differing = shapes.findIndex((shape, index) => !Bun.deepEquals(shape, staged[index]));

  if (shapes.length !== staged.length) {
    return [
      {
        what,
        detail: `the store holds ${String(staged.length)} events of it, and v1 needs ${String(shapes.length)}`,
      },
    ];
  }

  return differing === -1
    ? []
    : [{ what, detail: `its event ${String(differing + 1)} differs from what v1 held` }];
}
