import type { ProposalTables, ProposeDeps } from '@heynixie/proposals';
import { readLeftProposalIDs, readProposal, withdrawStakeInTransaction } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import { readMergedProposalIDs } from './read-merged-proposal-ids';
import { readMergedStakes } from './read-merged-stakes';

// Takes back the stake of a task in each open memory proposal it made or merged into, in the
// caller's transaction. A proposal settles as withdrawn when the task was its last proposer.
export async function withdrawTaskProposalsInTransaction(
  deps: ProposeDeps,
  tx: Transaction<unknown>,
  taskID: string,
): Promise<void> {
  const own = await tx
    .$extendTables<ProposalTables>()
    .selectFrom('proposals')
    .select('proposal_id')
    .where('family', '=', 'memory')
    .where('thread', '=', taskID)
    .where('state', 'in', ['pending', 'deferred'])
    .orderBy('created_sequence')
    .execute();

  const merged = await readMergedProposalIDs(tx, [taskID]);
  const left = await readLeftProposalIDs(tx, [taskID]);

  const proposalIDs = new Set([
    ...own.map((row) => row.proposal_id),
    ...[...merged].filter((proposalID) => !left.has(proposalID)),
  ]);

  for (const proposalID of proposalIDs) {
    const row = await readProposal(tx, proposalID);

    if (row === null || row.family !== 'memory') {
      continue;
    }

    const stakes = await readMergedStakes(tx, proposalID);

    await withdrawStakeInTransaction(deps, tx, {
      row,
      caller: taskID,
      mergedThreads: stakes.map((stake) => stake.thread),
      byProposer: false,
    });
  }
}
