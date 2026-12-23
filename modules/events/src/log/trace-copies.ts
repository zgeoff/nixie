import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { CopyTrace, SubjectRef, TracedEvent } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

interface FoundEvent extends TracedEvent {
  readonly seq: number;
  readonly isErased: boolean;
}

// Reads only stored rows, so it passes through an event whose words are gone or whose record is
// damaged.
export async function traceCopies(
  tx: ReadTransaction,
  subjects: readonly SubjectRef[],
): Promise<CopyTrace> {
  const found = new Map<string, FoundEvent>();
  const followed = new Map<string, SubjectRef>();

  // Reached only as what another event was copied from, so their other copies stay.
  const originIDs = new Set<string>();

  const pendingSubjects = [...subjects];
  const pendingEvents: FoundEvent[] = [];

  const add = (events: readonly FoundEvent[]): void => {
    for (const event of events) {
      // One first reached as an origin is looked at again, now for its own imported copies.
      if (!found.has(event.eventID) || originIDs.delete(event.eventID)) {
        found.set(event.eventID, event);
        pendingEvents.push(event);
      }
    }
  };

  while (pendingSubjects.length > 0 || pendingEvents.length > 0) {
    const subject = pendingSubjects.shift();

    if (subject !== undefined) {
      if (!followed.has(toKey(subject))) {
        followed.set(toKey(subject), subject);

        const own = await readOwnEvents(tx, subject);
        const holders = await readHolders(tx, subject);

        // What is already an origin stays one, or a forget of one copy would take the others.
        add(own.filter((event) => !found.has(event.eventID)));
        add(holders);
      }

      continue;
    }

    const event = pendingEvents.shift();

    if (event === undefined) {
      continue;
    }

    const origins = await readOrigins(tx, event.eventID);

    for (const origin of origins) {
      if (!found.has(origin.eventID)) {
        originIDs.add(origin.eventID);
        found.set(origin.eventID, origin);
        pendingEvents.push(origin);
      }
    }

    if (!originIDs.has(event.eventID)) {
      const imported = await readImportedCopies(tx, event.eventID);

      add(imported);
    }

    if (followed.has(toKey(event.subject))) {
      continue;
    }

    const own = await readOwnEvents(tx, event.subject);

    // A copy of a subject that keeps other events may copy only those, so it stays.
    const isWhole = own.every((sibling) => sibling.isErased || found.has(sibling.eventID));

    if (isWhole) {
      pendingSubjects.push(event.subject);
    }
  }

  const events = [...found.values()]
    .toSorted((left, right) => left.seq - right.seq)
    .map((event): TracedEvent => ({ eventID: event.eventID, subject: event.subject }));

  return { events, subjects: [...followed.values()] };
}

function toKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}

async function readOwnEvents(tx: ReadTransaction, subject: SubjectRef): Promise<FoundEvent[]> {
  const rows = await selectFound(tx)
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .execute();

  return rows.map((row) => toFoundEvent(row));
}

function selectFound(tx: ReadTransaction) {
  return EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select(['events_log.event_id', 'seq', 'subject_type', 'subject_id', 'erased'])
    .where('kind', '<>', ERASED_KIND)
    .orderBy('seq');
}

interface FoundRow {
  readonly event_id: string;
  readonly seq: number;
  readonly subject_type: string;
  readonly subject_id: string;
  readonly erased: number;
}

function toFoundEvent(row: FoundRow): FoundEvent {
  return {
    eventID: row.event_id,
    seq: row.seq,
    subject: { type: row.subject_type, id: row.subject_id },
    isErased: row.erased === 1,
  };
}

// The events that repeat the subject's words.
async function readHolders(tx: ReadTransaction, subject: SubjectRef): Promise<FoundEvent[]> {
  const rows = await selectFound(tx)
    .where('event_id', 'in', (eb) =>
      eb
        .selectFrom('events_references')
        .select('events_references.event_id')
        .where('role', 'in', ['copies', 'quotes'])
        .where('target_type', '=', subject.type)
        .where('target_id', '=', subject.id),
    )
    .execute();

  return rows.map((row) => toFoundEvent(row));
}

// The imported events that the event was copied from.
async function readOrigins(tx: ReadTransaction, eventID: string): Promise<FoundEvent[]> {
  const rows = await selectFound(tx)
    .where('event_id', 'in', (eb) =>
      eb
        .selectFrom('events_references')
        .select('events_references.target_id')
        .where('events_references.event_id', '=', eventID)
        .where('role', '=', 'copied-from')
        .where('target_type', '=', 'event'),
    )
    .execute();

  return rows.map((row) => toFoundEvent(row));
}

// The imported events that were copied from the event.
async function readImportedCopies(tx: ReadTransaction, eventID: string): Promise<FoundEvent[]> {
  const rows = await selectFound(tx)
    .where('event_id', 'in', (eb) =>
      eb
        .selectFrom('events_references')
        .select('events_references.event_id')
        .where('role', '=', 'copied-from')
        .where('target_type', '=', 'event')
        .where('target_id', '=', eventID),
    )
    .execute();

  return rows.map((row) => toFoundEvent(row));
}
