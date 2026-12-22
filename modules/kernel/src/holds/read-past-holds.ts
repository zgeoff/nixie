import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { EVERYTHING } from './constants.ts';
import type { PastHold } from './types.ts';

// The holds on the cause and on all of nixie that were lifted after a time, the earliest first.
// Work that was let through a pause reads the whole pause.
export async function readPastHolds(
  ktx: KernelReadTx | KernelWriteTx,
  cause: readonly SubjectRef[],
  afterMs: number,
): Promise<readonly PastHold[]> {
  const rows = await ktx.db
    .selectFrom('kernel_past_holds')
    .select(['subject_type', 'subject_id', 'since_ms', 'until_ms'])
    .where((where) =>
      where.or(
        [EVERYTHING, ...cause].map((subject) =>
          where.and([
            where('subject_type', '=', subject.type),
            where('subject_id', '=', subject.id),
          ]),
        ),
      ),
    )
    .where('until_ms', '>', afterMs)
    .orderBy('since_ms')
    .orderBy('until_ms')
    .orderBy('subject_type')
    .orderBy('subject_id')
    .execute();

  return rows.map((row) => ({
    subject: { type: row.subject_type, id: row.subject_id },
    scope: row.subject_type === EVERYTHING.type ? 'all' : 'cause',
    sinceMs: row.since_ms,
    untilMs: row.until_ms,
  }));
}
