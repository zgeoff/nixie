import type { RecordInput } from '@heynixie/log/records';
import { buildProposeDeps, readProposal, writeSettlement } from '@heynixie/proposals';
import { readSettlementTarget, writeThreadRecordInTransaction } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';
import { readMergedStakes } from '../proposal/read-merged-stakes';
import type { StoreParts } from '../types';
import type { PurgeFacts } from './read-purge-facts';

// Lapses each pending proposal of a purged item through the shared settlement, which closes its row
// and tells each proposer, as any other lapse does.
export async function writeProposalLapses(
  tx: Transaction<unknown>,
  parts: Pick<StoreParts, 'context'>,
  facts: Pick<PurgeFacts, 'pendingProposals'>,
): Promise<void> {
  const log = parts.context.log;

  const deps = {
    ...buildProposeDeps({
      log,
      clock: parts.context.gate.clock,
      definitions: parts.context.definitions,
    }),
    conversationThread: conversationTaskID,
    readSettlementTarget,
    writeThreadRecord: (writeTx: Transaction<unknown>, input: RecordInput) =>
      writeThreadRecordInTransaction(writeTx, { log }, input),
  };

  for (const proposal of facts.pendingProposals) {
    const row = await readProposal(tx, proposal.proposalID);

    if (row !== null) {
      await writeSettlement(deps, tx, {
        row,
        outcome: 'lapsed',
        answeredBy: null,
        usedBy: null,
        reason: null,
        detail: null,
        otherStakes: await readMergedStakes(tx, proposal.proposalID),
        byProposer: false,
      });
    }
  }
}
