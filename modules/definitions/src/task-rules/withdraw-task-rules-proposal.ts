import type { Log } from '@heynixie/log/records';
import type { ProposalTables } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import { withdrawRuleProposal } from '../proposed-rule/withdraw-rule-proposal';
import { readTaskRulesContext } from './read-task-rules-context';
import { buildTaskRulesKey } from './write-task-rules-proposal';

// Withdraws the job's open rule change proposal, in the caller's transaction, so a card made for
// another version of the job can never be approved.
export async function withdrawTaskRulesProposal(
  tx: Transaction<unknown>,
  log: Log,
  definitionID: string,
): Promise<void> {
  const open = await tx
    .$extendTables<ProposalTables>()
    .selectFrom('proposals')
    .select('proposal_id')
    .where('family', '=', 'rule_change')
    .where('cause', '=', 'task_rules')
    .where('same_thing', '=', buildTaskRulesKey(definitionID))
    .where('state', 'in', ['pending', 'deferred'])
    .execute();

  if (open.length === 0) {
    return;
  }

  const context = await readTaskRulesContext(tx, log);

  for (const row of open) {
    await withdrawRuleProposal(tx, context, row.proposal_id);
  }
}
