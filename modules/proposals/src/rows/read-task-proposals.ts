import type { Kysely } from 'kysely';
import type { SharedProposal } from '../answer/proposal-kind-handler';
import type { ProposalTables } from './proposal-tables';
import { toSharedProposal } from './to-shared-proposal';

export interface TaskProposalQuery {
  readonly taskID: string;

  // only the proposals that a record after this sequence created
  readonly afterSequence?: number;

  // the newest proposals to read
  readonly limit: number;
}

// The open and approved proposals that a task asked for, oldest first. A declined, lapsed or
// withdrawn proposal needs no state: nothing waits on it.
export async function readTaskProposals(
  db: Kysely<unknown>,
  query: TaskProposalQuery,
): Promise<readonly SharedProposal[]> {
  const rows = await db
    .$extendTables<ProposalTables>()
    .selectFrom('proposals')
    .selectAll()
    .where((eb) => eb.or([eb('task_id', '=', query.taskID), eb('thread', '=', query.taskID)]))
    .where('state', 'in', ['pending', 'deferred', 'approved'])
    .where('created_sequence', '>', query.afterSequence ?? 0)
    .orderBy('created_sequence', 'desc')
    .limit(query.limit)
    .execute();

  return rows.toReversed().map((row) => toSharedProposal(row));
}
