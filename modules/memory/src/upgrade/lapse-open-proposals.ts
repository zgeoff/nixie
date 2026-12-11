import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { SharedProposal } from '@heynixie/proposals';
import { readProposal, writeSettlement } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import { readItemKeys } from '../item-key/read-item-keys';
import { readMergedStakes } from '../proposal/read-merged-stakes';
import type { MemoryTables, ProposalOperationKind, StoreParts } from '../types';
import { buildProposalStateFilter } from '../utils/build-proposal-state-filter';
import { decodeProposalText } from '../utils/decode-proposal-text';
import { removeClosedProposalKeys } from '../utils/key/remove-closed-proposal-keys';
import { buildSettlementDeps } from './build-settlement-deps';

export interface LapsedMemoryProposal {
  readonly proposalID: string;

  // the short ID that the proposal's card showed; null for a row whose shared proposal is gone
  readonly shortID: string | null;
  readonly operation: ProposalOperationKind;
}

// The memory proposals that an older release left open, and the rows whose shared proposal is
// gone, which the upgrade's notice lists. The notice holds no text, since a log line holds envelope
// fields only.
export async function listOpenProposals(
  parts: StoreParts,
): Promise<readonly LapsedMemoryProposal[]> {
  const log = parts.context.log;

  const rows = await readUnresolvedRows(parts);

  return Promise.all(
    rows.map(async (row): Promise<LapsedMemoryProposal> => {
      const shared = await withWriteTransaction(log.writer, (tx) =>
        readOpenProposal(tx, row.proposal_id),
      );

      return {
        proposalID: row.proposal_id,
        shortID: shared?.shortID ?? null,
        operation: row.operation,
      };
    }),
  );
}

// Lapses each open memory proposal through the shared settlement, whose record on each proposer's
// thread holds the fact's text, so the assistant can write it again. A row whose shared proposal is
// gone closes with a lapse record of its own. A later call finds none.
export async function lapseOpenProposals(parts: StoreParts): Promise<void> {
  const log = parts.context.log;

  const rows = await readUnresolvedRows(parts);
  const texts = await readProposalTexts(parts, rows);

  const deps = buildSettlementDeps({
    log,
    clock: parts.context.clock,
    definitions: parts.context.definitions,
  });

  await withWriteTransaction(log.writer, async (tx) => {
    for (const row of rows) {
      const shared = await readOpenProposal(tx, row.proposal_id);

      if (shared === null) {
        await writeRecordsInTransaction(tx, log, [
          {
            kind: 'memory.proposal_lapsed',
            definitions: parts.context.definitions(),
            payload: { proposalID: row.proposal_id },
          },
        ]);

        continue;
      }

      const text = texts.get(row.proposal_id);

      const otherStakes = await readMergedStakes(tx, row.proposal_id);

      await writeSettlement(deps, tx, {
        row: shared,
        outcome: 'lapsed',
        answeredBy: null,
        usedBy: null,
        reason: null,
        detail: 'memory writes now apply under your rules, so write the fact again if it holds',
        otherStakes,
        byProposer: false,
        ...(text === undefined ? {} : { sentence: text }),
      });
    }
  });

  await removeClosedProposalKeys(parts);
}

// The rows that no record closed: those whose shared proposal is still open, and those whose
// shared proposal is gone.
function readUnresolvedRows(parts: StoreParts) {
  return parts.context.log.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_proposals')
    .selectAll()
    .where('resolved_sequence', 'is', null)
    .where((eb) =>
      eb.or([
        buildProposalStateFilter({ state: 'open' }),
        buildProposalStateFilter({ state: 'missing' }),
      ]),
    )
    .orderBy('created_sequence')
    .execute();
}

async function readProposalTexts(
  parts: StoreParts,
  rows: readonly {
    proposal_id: string;
    item_id: string;
    sealed: string;
    created_sequence: number;
  }[],
): Promise<ReadonlyMap<string, string>> {
  const keys = await readItemKeys(
    parts.context.log,
    rows.map((row) => ({ value: 'proposal', itemID: row.item_id, sequence: row.created_sequence })),
  );

  const texts = await Promise.all(
    rows.map(async (row, index) => {
      const opened = keys[index];

      if (opened?.status !== 'readable') {
        return null;
      }

      const decoded = await decodeProposalText(opened.key, row.proposal_id, row.sealed).catch(
        () => null,
      );

      return decoded === null ? null : ([row.proposal_id, decoded.text] as const);
    }),
  );

  return new Map(texts.filter((entry) => entry !== null));
}

async function readOpenProposal(
  tx: Transaction<unknown>,
  proposalID: string,
): Promise<SharedProposal | null> {
  const shared = await readProposal(tx, proposalID);

  return shared === null || (shared.state !== 'pending' && shared.state !== 'deferred')
    ? null
    : shared;
}
