import { withWriteTransaction } from '@heynixie/log/records';
import { readProposal, writeSettlement } from '@heynixie/proposals';
import { readMergedStakes } from '../proposal/read-merged-stakes';
import type { MemoryTables, ProposalOperationKind, StoreParts } from '../types';
import { buildProposalStateFilter } from '../utils/build-proposal-state-filter';
import { removeClosedProposalKeys } from '../utils/key/remove-closed-proposal-keys';
import { buildSettlementDeps } from './build-settlement-deps';

export interface LapsedMemoryProposal {
  // the short ID that the proposal's card showed
  readonly shortID: string;
  readonly operation: ProposalOperationKind;
}

// The memory proposals that were still open when an older release stopped holding writes for
// review, which the upgrade's notice lists before it lapses them. The notice holds no text, since a
// log line holds envelope fields only.
export async function listOpenProposals(
  parts: StoreParts,
): Promise<readonly LapsedMemoryProposal[]> {
  const log = parts.context.log;

  const open = await readOpenRows(parts);

  const listed = await Promise.all(
    open.map(async (row): Promise<LapsedMemoryProposal | null> => {
      const shared = await withWriteTransaction(log.writer, (tx) =>
        readProposal(tx, row.proposal_id),
      );

      return shared === null ? null : { shortID: shared.shortID, operation: row.operation };
    }),
  );

  return listed.filter((proposal) => proposal !== null);
}

// Lapses each memory proposal that is still open through the shared settlement, which tells each
// proposer. A later call finds none.
export async function lapseOpenProposals(parts: StoreParts): Promise<void> {
  const log = parts.context.log;

  const open = await readOpenRows(parts);

  const deps = buildSettlementDeps({
    log,
    clock: parts.context.clock,
    definitions: parts.context.definitions,
  });

  await withWriteTransaction(log.writer, async (tx) => {
    for (const row of open) {
      const shared = await readProposal(tx, row.proposal_id);

      if (shared !== null) {
        await writeSettlement(deps, tx, {
          row: shared,
          outcome: 'lapsed',
          answeredBy: null,
          usedBy: null,
          reason: null,
          detail: null,
          otherStakes: await readMergedStakes(tx, row.proposal_id),
          byProposer: false,
        });
      }
    }
  });

  await removeClosedProposalKeys(parts);
}

function readOpenRows(parts: StoreParts) {
  return parts.context.log.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .selectAll()
    .where(buildProposalStateFilter({ state: 'open' }))
    .orderBy('created_sequence')
    .execute();
}
