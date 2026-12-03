import { withWriteTransaction } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import type { ProposalKindHandler, SharedProposal } from '../answer/proposal-kind-handler';
import type { ProposalCoreDeps } from '../answer/types';
import { buildApplyRun } from '../propose/build-apply-run';
import { buildDiscardedOutcome } from '../propose/build-discarded-outcome';
import { readDueProposals } from './read-due-proposals';

interface LapseOptions {
  // a wait inside the transaction that lapses a row, before it commits, which the test build arms
  readonly beforeLapseCommit?: (proposalID: string) => Promise<void>;
}

// One sweep lapses every family's open rows that passed their lapse, through each family's discard,
// or with nothing to undo for a family with no handler. A row whose lapse throws stays open for the
// next sweep, and a family that owns its transaction lapses one row at a time in its own.
export async function runProposalLapses(
  deps: ProposalCoreDeps,
  options: LapseOptions = {},
): Promise<number> {
  const due = await withWriteTransaction(deps.log.writer, (tx) =>
    readDueProposals(tx, deps.clock.now()),
  );

  const counted = { lapsed: 0 };

  for (const row of due) {
    const handler = deps.handlers.get(row.family);

    const lapsed = await lapseRow(deps, row.id, options).catch((error: unknown) => {
      if (handler?.ownsTransaction === true) {
        return false;
      }

      throw error;
    });

    counted.lapsed += lapsed ? 1 : 0;
  }

  return counted.lapsed;
}

// What a family with no handler undoes on a lapse: nothing, because only its own records hold it.
const holdsNothingHandler = {
  ownsTransaction: false,
  discard: (_run, row, outcome) => Promise.resolve(buildDiscardedOutcome(row, outcome)),
} satisfies Pick<ProposalKindHandler, 'ownsTransaction' | 'discard'>;

class NoLongerDueError extends Error {
  override readonly name = 'NoLongerDueError';
}

// The row is read again inside the transaction that closes it, so an answer or a defer that
// committed after the sweep's first read keeps the row from lapsing.
async function lapseRow(
  deps: ProposalCoreDeps,
  proposalID: string,
  options: LapseOptions,
): Promise<boolean> {
  const loaded = await withWriteTransaction(deps.log.writer, (tx) =>
    readDueRow(deps, tx, proposalID),
  );

  if (loaded === null) {
    return false;
  }

  const handler = deps.handlers.get(loaded.family) ?? holdsNothingHandler;
  const facts = { row: loaded, outcome: 'lapsed', answer: null, byProposer: false } as const;

  if (handler.ownsTransaction) {
    const guard = async (tx: Transaction<unknown>): Promise<void> => {
      if ((await readDueRow(deps, tx, proposalID)) === null) {
        throw new NoLongerDueError();
      }
    };

    const run = buildApplyRun(deps, facts, { tx: null, guard });

    try {
      const discarded = await handler.discard(run, loaded, 'lapsed', null);

      return discarded.status === 'done';
    } catch (error) {
      if (error instanceof NoLongerDueError) {
        return false;
      }

      throw error;
    }
  }

  return withWriteTransaction(deps.log.writer, async (tx) => {
    const fresh = await readDueRow(deps, tx, proposalID);

    if (fresh === null) {
      return false;
    }

    const run = buildApplyRun(
      deps,
      { ...facts, row: fresh },
      { tx, guard: () => Promise.resolve() },
    );

    const discarded = await handler.discard(run, fresh, 'lapsed', null);

    if (discarded.status === 'refused') {
      return false;
    }

    await run.settle(tx, discarded);

    if (NIXIE_TEST_BUILD) {
      await options.beforeLapseCommit?.(fresh.id);
    }

    return true;
  });
}

async function readDueRow(
  deps: ProposalCoreDeps,
  tx: Transaction<unknown>,
  proposalID: string,
): Promise<SharedProposal | null> {
  const rows = await readDueProposals(tx, deps.clock.now());

  return rows.find((candidate) => candidate.id === proposalID) ?? null;
}
