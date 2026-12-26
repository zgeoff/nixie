import type { WriteTransaction } from '@heynixie/storage';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// Records the subject's short ID. Giving the same one again changes nothing; a second short ID for
// the subject, or one another subject holds, is refused, because surfaces would show two handles.
export async function writeShortID(
  tx: WriteTransaction,
  subject: SubjectRef,
  shortID: string,
): Promise<void> {
  const db = EVENTS_OWNER.toTables(tx);

  const held = await db
    .selectFrom('events_short_ids')
    .select(['short_id', 'subject_type', 'subject_id'])
    .where((eb) =>
      eb.or([
        eb('short_id', '=', shortID),
        eb.and([eb('subject_type', '=', subject.type), eb('subject_id', '=', subject.id)]),
      ]),
    )
    .execute();

  const clash = held.find(
    (row) =>
      row.short_id !== shortID ||
      row.subject_type !== subject.type ||
      row.subject_id !== subject.id,
  );

  if (clash !== undefined) {
    const message =
      clash.short_id === shortID
        ? `short ID ${shortID} already names ${clash.subject_type} ${clash.subject_id}`
        : `${subject.type} ${subject.id} already has the short ID ${clash.short_id}`;

    throw new Error(message);
  }

  if (held.length === 0) {
    await db
      .insertInto('events_short_ids')
      .values({ short_id: shortID, subject_type: subject.type, subject_id: subject.id })
      .execute();
  }
}
