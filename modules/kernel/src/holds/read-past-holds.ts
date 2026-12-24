import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { EVERYTHING } from './constants.ts';
import type { HoldsTables, PastHold } from './types.ts';

// The holds on the cause and on all of nixie that were lifted after a time, the earliest first.
// Work that was let through a pause reads the whole pause.
export async function readPastHolds(
  ktx: KernelReadTx | KernelWriteTx,
  cause: readonly SubjectRef[],
  afterMs: number,
): Promise<readonly PastHold[]> {
  const rows = await ktx.db
    .selectFrom('kernel_past_holds')
    .select(['subject_type', 'subject_id', 'since_ms', 'until_ms', 'copy_id', 'taken_at_ms'])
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

  return rows.map((row) => toPastHold(row));
}

type PastHoldRow = Omit<HoldsTables['kernel_past_holds'], 'event_id'>;

function toPastHold(row: PastHoldRow): PastHold {
  const hold = {
    subject: { type: row.subject_type, id: row.subject_id },
    scope: row.subject_type === EVERYTHING.type ? 'all' : 'cause',
    sinceMs: row.since_ms,
    untilMs: row.until_ms,
  } as const;

  return row.copy_id === null || row.taken_at_ms === null
    ? hold
    : { ...hold, restored: { copyID: row.copy_id, takenAtMs: row.taken_at_ms } };
}
