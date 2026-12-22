import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { readSubjectState } from './read-subject-state.ts';

// True when the subject has events of its owner and none of them is present. With afterSeq, true only
// when the log recorded the erasure of one of them after that seq.
export async function readIsErased(
  tx: ReadTransaction,
  subject: SubjectRef,
  afterSeq?: number,
): Promise<boolean> {
  const state = await readSubjectState(tx, subject);

  if (state !== 'erased' || afterSeq === undefined) {
    return state === 'erased';
  }

  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log as erased')
    .innerJoin('events_references as erasure', 'erasure.target_id', 'erased.event_id')
    .innerJoin('events_log as record', 'record.event_id', 'erasure.event_id')
    .select('record.seq')
    .where('erased.subject_type', '=', subject.type)
    .where('erased.subject_id', '=', subject.id)
    .where('erased.kind', '<>', ERASED_KIND)
    .where('erasure.target_type', '=', 'events.event')
    .where('erasure.role', '=', 'erases')
    .where('record.kind', '=', ERASED_KIND)
    .where('record.seq', '>', afterSeq)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
