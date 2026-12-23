import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';

// When each subject last decided a ruling, by ID, with no entry for one that never did.
export async function readLastCredited(
  ktx: KernelReadTx,
  subjects: readonly SubjectRef[],
): Promise<ReadonlyMap<string, number>> {
  const credited = new Map<string, number>();

  const byType = Map.groupBy(subjects, (subject) => subject.type);

  for (const [type, listed] of byType) {
    const rows = await ktx.db
      .selectFrom('kernel_credits')
      .select(['subject_id', 'last_at_ms'])
      .where('subject_type', '=', type)
      .where(
        'subject_id',
        'in',
        listed.map((subject) => subject.id),
      )
      .execute();

    for (const row of rows) {
      credited.set(row.subject_id, row.last_at_ms);
    }
  }

  return credited;
}
