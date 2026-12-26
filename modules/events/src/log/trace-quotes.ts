import type { ReadTransaction } from '@heynixie/storage';
import type { CopyTrace, SubjectRef, TracedEvent } from '../types.ts';
import type { FoundEvent } from './read-linked-events.ts';
import { readLinkedEvents } from './read-linked-events.ts';

interface Reached {
  readonly events: readonly FoundEvent[];
  readonly subjects: readonly SubjectRef[];
}

// Adds what quotes one of the subjects, then what quotes the subject of such an event, as a thread's
// transcript quotes a message. A quote of a subject that keeps other events may quote only those, so
// it stays.
export async function traceQuotes(tx: ReadTransaction, reached: Reached): Promise<CopyTrace> {
  const found = new Map(reached.events.map((event) => [event.eventID, event]));
  const subjects = new Map(reached.subjects.map((subject) => [toKey(subject), subject]));

  const addWholeSubjects = async (events: readonly FoundEvent[]): Promise<void> => {
    for (const event of events) {
      const own = await readLinkedEvents(tx, { kind: 'own', subject: event.subject });

      if (own.every((one) => one.isErased || found.has(one.eventID))) {
        subjects.set(toKey(event.subject), event.subject);
      }
    }
  };

  await addWholeSubjects(reached.events);

  const copied = [...subjects.values()];

  // A map's loop also visits what is added while it runs.
  for (const subject of subjects.values()) {
    const quoting = await readLinkedEvents(tx, { kind: 'quotes', subject });

    for (const event of quoting) {
      found.set(event.eventID, event);
    }

    await addWholeSubjects(quoting);
  }

  const events = [...found.values()]
    .toSorted((left, right) => left.seq - right.seq)
    .map((event): TracedEvent => ({
      eventID: event.eventID,
      kind: event.kind,
      subject: event.subject,
    }));

  return { events, copied, subjects: [...subjects.values()] };
}

function toKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}
