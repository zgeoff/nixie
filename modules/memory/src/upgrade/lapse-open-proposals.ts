import { withWriteTransaction } from '@heynixie/log/records';
import { readProposal, writeSettlement } from '@heynixie/proposals';
import { readItemKeys } from '../item-key/read-item-keys';
import { readMergedStakes } from '../proposal/read-merged-stakes';
import type { MemoryTables, ProposalOperationKind, StoreParts } from '../types';
import { buildProposalStateFilter } from '../utils/build-proposal-state-filter';
import { decodeProposalText } from '../utils/decode-proposal-text';
import { removeClosedProposalKeys } from '../utils/key/remove-closed-proposal-keys';
import { buildSettlementDeps } from './build-settlement-deps';

export interface LapsedMemoryProposal {
  // the short ID that the proposal's card showed
  readonly shortID: string;
  readonly operation: ProposalOperationKind;

  // the text the proposal held, or null when its key is gone
  readonly text: string | null;
}

// A memory proposal that was still open when an older release stopped holding writes for review
// lapses through the shared settlement, which tells each proposer. Its text is read before the keys
// of a proposal for a new item close. A later call finds none.
export async function lapseOpenProposals(
  parts: StoreParts,
): Promise<readonly LapsedMemoryProposal[]> {
  const log = parts.context.log;

  const open = await log.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .selectAll()
    .where(buildProposalStateFilter({ state: 'open' }))
    .orderBy('created_sequence')
    .execute();

  const keys = await readItemKeys(
    log,
    open.map((row) => ({ value: 'proposal', itemID: row.item_id, sequence: row.created_sequence })),
  );

  const listed = await Promise.all(
    open.map(async (row, index): Promise<LapsedMemoryProposal | null> => {
      const opened = keys[index];

      const shared = await withWriteTransaction(log.writer, (tx) =>
        readProposal(tx, row.proposal_id),
      );

      if (shared === null) {
        return null;
      }

      const decoded =
        opened?.status === 'readable'
          ? await decodeProposalText(opened.key, row.proposal_id, row.sealed)
          : null;

      const text = decoded === null ? null : decoded.text;

      return { shortID: shared.shortID, operation: row.operation, text };
    }),
  );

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

  return listed.filter((proposal) => proposal !== null);
}
