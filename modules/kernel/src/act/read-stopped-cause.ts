import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';

// The first subject of the cause that has been stopped, or null while every one still runs.
export async function readStoppedCause(
  ktx: KernelReadTx | KernelWriteTx,
  cause: readonly SubjectRef[],
): Promise<SubjectRef | null> {
  for (const subject of cause) {
    const row = await ktx.db
      .selectFrom('kernel_stopped_causes')
      .select('cause_id')
      .where('cause_type', '=', subject.type)
      .where('cause_id', '=', subject.id)
      .executeTakeFirst();

    if (row !== undefined) {
      return subject;
    }
  }

  return null;
}
