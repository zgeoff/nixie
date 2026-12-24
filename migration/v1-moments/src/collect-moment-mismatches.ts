import type { ImportRecord } from '@heynixie/events/import';
import { TOOL_USE_TYPE } from '@heynixie/moments/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

// One staged event of moments, as the verify step reads it back from the log.
export interface StagedMomentEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: { readonly type: string; readonly id: string };
  readonly shortID: string | null;
  readonly references: unknown;
  readonly clear: unknown;

  // null once erased
  readonly payload: unknown;
}

const COMPARED_FIELDS = [
  'kind',
  'atMs',
  'actorID',
  'subject',
  'shortID',
  'references',
  'clear',
  'payload',
] as const;

// Compares the events that the plan calls for with those the staged log holds, in order. The IDs
// that the import draws are left out. It names no value, so a report never shows a moment's words.
export function collectMomentMismatches(
  expected: readonly ImportRecord[],
  staged: readonly StagedMomentEvent[],
): Mismatch[] {
  // Only the first event of a subject says its short ID, and the log gives it with each.
  const shortIDs = new Map(
    expected.flatMap((record): [string, string][] =>
      record.shortID === undefined ? [] : [[record.subject.id, record.shortID]],
    ),
  );

  const wanted = expected.map((record) =>
    toStagedShape(record, shortIDs.get(record.subject.id) ?? null),
  );

  if (wanted.length !== staged.length) {
    return [
      {
        what: 'moments',
        detail: `the staged log holds ${staged.length} events where the v1 moments need ${wanted.length}`,
      },
    ];
  }

  return wanted.flatMap((want, index) => {
    const found = staged[index];
    const shown = found === undefined ? undefined : hideDrawnID(found);

    const fields = COMPARED_FIELDS.filter(
      (name) => JSON.stringify(want[name]) !== JSON.stringify(shown?.[name]),
    );

    return fields.length === 0
      ? []
      : [
          {
            what: `${want.subject.type} ${want.subject.id}`.trim(),
            detail: `event ${index + 1} of the moments differs in ${fields.join(', ')}`,
          },
        ];
  });
}

function toStagedShape(record: ImportRecord, shortID: string | null): StagedMomentEvent {
  return hideDrawnID({
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    subject: record.subject,
    shortID,
    references: record.references ?? [],
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  });
}

// The import draws both IDs of each kept tool use.
function hideDrawnID(event: StagedMomentEvent): StagedMomentEvent {
  return event.subject.type === TOOL_USE_TYPE
    ? { ...event, subject: { type: TOOL_USE_TYPE, id: '' }, shortID: null }
    : event;
}
