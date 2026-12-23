import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';

const SUBJECT_TABLES = [
  'kernel_action_reads',
  'kernel_action_sources',
  'kernel_private_subjects',
] as const;

// When the user last opened the private words of an action that read, wrote or used the subject, or
// null. A card that still waits, or whose action never ran, counts by what the action was to use.
export async function readPrivateOpenedAtMs(
  ktx: KernelReadTx,
  subject: SubjectRef,
): Promise<number | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select((eb) => eb.fn.max('private_opened_at_ms').as('atMs'))
    .where('private_opened_at_ms', 'is not', null)
    .where((eb) =>
      eb.or(
        SUBJECT_TABLES.map((table) =>
          eb(
            'action_id',
            'in',
            eb
              .selectFrom(table)
              .select('action_id')
              .where('subject_type', '=', subject.type)
              .where('subject_id', '=', subject.id),
          ),
        ),
      ),
    )
    .executeTakeFirst();

  return row?.atMs ?? null;
}
