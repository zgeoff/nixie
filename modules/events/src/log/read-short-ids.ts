import type { ReadTransaction } from '@heynixie/storage';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

// The short ID of each subject that has one, under the subject's key from toSubjectKey.
export async function readShortIDs(
  tx: ReadTransaction,
  subjects: readonly SubjectRef[],
): Promise<ReadonlyMap<string, string>> {
  const distinct = new Map(subjects.map((subject) => [toSubjectKey(subject), subject]));

  // The 2 lists also match one subject's type with another's ID. Such a row sits under its own key,
  // so it never answers for a subject it doesn't name.
  const rows = await readByChunk([...distinct.values()], (chunk) => {
    const types = new Set(chunk.map((subject) => subject.type));
    const ids = new Set(chunk.map((subject) => subject.id));

    return EVENTS_OWNER.toTables(tx)
      .selectFrom('events_short_ids')
      .selectAll()
      .where('subject_type', 'in', [...types])
      .where('subject_id', 'in', [...ids])
      .execute();
  });

  return new Map(
    rows.map((row) => [toSubjectKey({ type: row.subject_type, id: row.subject_id }), row.short_id]),
  );
}

export function toSubjectKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}
