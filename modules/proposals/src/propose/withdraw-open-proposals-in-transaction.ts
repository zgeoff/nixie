import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import type { ProposeDeps } from '../answer/types';
import type { ProposalTables } from '../rows/proposal-tables';
import { withdrawInTransaction } from './withdraw-in-transaction';

// Settles each open proposal that a task made as withdrawn, in the caller's transaction, whatever
// its family.
export async function withdrawOpenProposalsInTransaction(
  deps: ProposeDeps,
  tx: Transaction<unknown>,
  taskID: string,
): Promise<void> {
  const open = await tx
    .$extendTables<ProposalTables>()
    .selectFrom('proposals')
    .select(['proposal_id', 'family'])
    .where((eb) => eb.or([eb('task_id', '=', taskID), eb('thread', '=', taskID)]))
    .where('state', 'in', ['pending', 'deferred'])
    .orderBy('created_sequence')
    .execute();

  for (const row of open) {
    const withdrawal = await withdrawInTransaction(deps, tx, row.proposal_id, {
      byProposer: false,
    });

    invariant(
      withdrawal.status !== 'refused',
      `the stop has no handler for the ${row.family} proposal ${row.proposal_id}`,
    );
  }
}
