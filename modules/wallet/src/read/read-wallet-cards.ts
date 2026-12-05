import type { BudgetStatus } from '@heynixie/budgets';
import type { ListedEntry } from '@heynixie/vault';
import type { Kysely } from 'kysely';
import type { WalletTables } from '../types';
import { formatUSD } from './format-usd';

export interface ListedCard {
  readonly card: string;
  readonly label: string;
  readonly group: string;
  readonly isLocked: boolean;
  readonly month: {
    readonly liftBudget: string;
    readonly liftSpent: string;
    readonly left: string;
    readonly approvedSpent: string;
  };
}

interface CardFacts {
  readonly entries: readonly ListedEntry[];
  readonly statuses: readonly BudgetStatus[];
  readonly db: Kysely<unknown>;
}

// Each card that the vault still holds, with what its budget allows and has counted this month.
// The lifted spend is the ledger's figure. The approved spend sums the purchases that the user
// approved in the same period, which the ledger never counts.
export async function readWalletCards(facts: CardFacts): Promise<readonly ListedCard[]> {
  const cards = facts.entries.filter(
    (entry) => entry.kind === 'card' && entry.state !== 'forgotten',
  );

  const fingerprints = await readFingerprints(facts.db);

  const listed: ListedCard[] = [];

  for (const card of cards) {
    const status = facts.statuses.find((candidate) => candidate.id === card.budget);

    if (status === undefined) {
      continue;
    }

    const fingerprint = fingerprints.get(card.account);

    const approvedMicros =
      fingerprint === undefined ? 0 : await sumApproved(facts.db, fingerprint, status);

    listed.push({
      card: card.account,
      label: card.label ?? '',
      group: card.group,
      isLocked: card.isLocked,
      month: {
        liftBudget: formatUSD(status.limitMicros),
        liftSpent: formatUSD(status.spentMicros),
        left: formatUSD(Math.max(0, status.limitMicros - status.spentMicros)),
        approvedSpent: formatUSD(approvedMicros),
      },
    });
  }

  return listed;
}

async function readFingerprints(db: Kysely<unknown>): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .$extendTables<WalletTables>()
    .selectFrom('vault_entries')
    .select(['account', 'fingerprint'])
    .where('kind', '=', 'card')
    .execute();

  return new Map(
    rows.flatMap((row) => (row.fingerprint === null ? [] : [[row.account, row.fingerprint]])),
  );
}

async function sumApproved(
  db: Kysely<unknown>,
  fingerprint: string,
  status: BudgetStatus,
): Promise<number> {
  const row = await db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select((eb) => eb.fn.sum<number | null>('charged_micros').as('total'))
    .where('card', '=', fingerprint)
    .where('approval', '!=', 'lift')
    .where('recorded_at', '>=', status.periodStartsAtMs)
    .where('recorded_at', '<', status.resetsAt)
    .executeTakeFirst();

  return Number(row?.total ?? 0);
}
