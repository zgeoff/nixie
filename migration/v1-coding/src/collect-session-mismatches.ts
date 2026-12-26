import type { JsonObject, Reference, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch, StagedStore } from '@heynixie/v1-import/extension';
import { buildSessionRecords } from './build-session-records.ts';
import type { PlannedSession } from './types.ts';

export interface StagedSessionEvent {
  readonly eventID: string;
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly Reference[];
  readonly clear: JsonObject;

  // null when it can't be read back
  readonly payload: JsonObject | null;
}

// Compares each planned session with the staged events of the session that has its outside ID. A
// mismatch names a session by its short ID or its time, and never says its words.
export function collectSessionMismatches(
  sessions: readonly PlannedSession[],
  events: readonly StagedSessionEvent[],
  target: Pick<StagedStore, 'actors'>,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];
  const staged = [...Map.groupBy(events, (event) => event.subject.id).values()];

  for (const session of sessions) {
    const what =
      session.shortID === null
        ? `a coding session of ${new Date(session.events[0].atMs).toISOString()}`
        : `coding session ${session.shortID}`;

    const found = staged.filter(
      (group) =>
        group.some((event) => event.clear['externalID'] === session.externalID) &&
        (session.shortID === null || group[0]?.shortID === session.shortID),
    );

    const [own] = found;

    if (own === undefined || found.length > 1) {
      mismatches.push({
        what,
        detail: `is ${String(found.length)} sessions in the staged store, expected 1`,
      });
    } else if (own.length === session.events.length) {
      const fields = collectDifferingFields(session, own, target);

      if (fields.length > 0) {
        mismatches.push({
          what,
          detail: `its staged events differ from v1 in ${fields.join(', ')}`,
        });
      }
    } else {
      mismatches.push({
        what,
        detail: `has ${String(own.length)} staged events, expected ${String(session.events.length)}`,
      });
    }
  }

  if (staged.length > sessions.length) {
    mismatches.push({
      what: 'coding sessions',
      detail: `the staged log holds ${String(staged.length)} coding sessions, expected ${String(sessions.length)}`,
    });
  }

  return mismatches;
}

const COMPARED_FIELDS = [
  'kind',
  'atMs',
  'actorID',
  'shortID',
  'references',
  'clear',
  'payload',
] as const;

// The import made the IDs, so the plan is built again with the ones that the store holds.
function collectDifferingFields(
  session: PlannedSession,
  events: readonly StagedSessionEvent[],
  target: Pick<StagedStore, 'actors'>,
): readonly string[] {
  const wanted = buildSessionRecords(
    session,
    {
      sessionID: events[0]?.subject.id ?? '',
      shortID: session.shortID ?? events[0]?.shortID ?? '',
      eventIDs: events.map((event) => event.eventID),
    },
    target,
  ).map((record) => toComparable(record));

  return COMPARED_FIELDS.filter((field) =>
    events.some((event, index) => !Bun.deepEquals(event[field], wanted[index]?.[field])),
  );
}

function toComparable(record: ImportRecord): Omit<StagedSessionEvent, 'eventID'> {
  return {
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    subject: record.subject,
    shortID: record.shortID ?? null,
    references: record.references ?? [],
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  };
}
