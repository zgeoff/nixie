import type { KernelReadTx } from '../kernel-parts.ts';
import { selectWaitingIDs } from './select-waiting-ids.ts';

// How many actions that haven't ended each subject of the type caused, by its ID, with no entry for a
// subject with none. A routine read never counts.
export async function readOpenActionCounts(
  ktx: KernelReadTx,
  subjectType: string,
): Promise<ReadonlyMap<string, number>> {
  const rows = await ktx.db
    .selectFrom('kernel_actions')
    .innerJoin('kernel_action_causes', 'kernel_action_causes.action_id', 'kernel_actions.action_id')
    .select((eb) => ['kernel_action_causes.subject_id', eb.fn.countAll<number>().as('count')])
    .where('kernel_action_causes.subject_type', '=', subjectType)
    .where('kernel_actions.routine', '=', 0)
    .where((eb) =>
      eb.or([
        eb('kernel_actions.state', '=', 'preparing'),
        eb('kernel_actions.action_id', 'in', selectWaitingIDs(ktx)),
      ]),
    )
    .groupBy('kernel_action_causes.subject_id')
    .execute();

  return new Map(rows.map((row) => [row.subject_id, row.count]));
}
