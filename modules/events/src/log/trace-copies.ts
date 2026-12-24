import type { ReadTransaction } from '@heynixie/storage';
import type { CopyTrace, SubjectRef } from '../types.ts';
import type { FoundEvent } from './read-linked-events.ts';
import { readLinkedEvents } from './read-linked-events.ts';
import { traceQuotes } from './trace-quotes.ts';

// The subject's own events, each event that copies the subject, the imported history that any of
// those came from or went to, and what quotes any of them. A copy of a copy stays.
export async function traceCopies(tx: ReadTransaction, subject: SubjectRef): Promise<CopyTrace> {
  const own = await readLinkedEvents(tx, { kind: 'own', subject });
  const copies = await readLinkedEvents(tx, { kind: 'copies', subject });

  const reached = [...own, ...copies];
  const history: FoundEvent[] = [];

  for (const event of reached) {
    const origins = await readLinkedEvents(tx, { kind: 'origins', eventID: event.eventID });
    const imported = await readLinkedEvents(tx, { kind: 'imported', eventID: event.eventID });

    history.push(...origins, ...imported);
  }

  return traceQuotes(tx, { events: [...reached, ...history], subjects: [subject] });
}
