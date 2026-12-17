import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef, SubjectState } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// Present while any event of the subject is, erased once every one is, and unknown when the log
// holds none. The log's own erasure records name the subject too, and never count.
export async function readSubjectState(
  tx: ReadTransaction,
  subject: SubjectRef,
): Promise<SubjectState> {
  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select((eb) => [
      eb.fn.countAll<number>().as('total'),
      eb.fn.sum<number>('erased').as('erased'),
    ])
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .where('kind', '<>', ERASED_KIND)
    .executeTakeFirstOrThrow();

  if (row.total === 0) {
    return 'unknown';
  }

  return row.erased === row.total ? 'erased' : 'present';
}
