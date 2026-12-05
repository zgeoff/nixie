import { readRulesInForce } from '@heynixie/definitions';
import type { ListedEntry } from '@heynixie/vault';
import type { Kysely } from 'kysely';

export interface ListedLift {
  readonly card: string;
  readonly merchants: readonly string[];
  readonly perActionDollars: number;
}

// The allow rules in force whose lift names the budget of a card that the vault still holds
export async function readCardLifts(
  db: Kysely<unknown>,
  entries: readonly ListedEntry[],
  nowMs: number,
): Promise<readonly ListedLift[]> {
  const cards = new Map(
    entries.flatMap((entry) =>
      entry.kind === 'card' && entry.state !== 'forgotten' && entry.budget !== null
        ? [[entry.budget, entry.account] as const]
        : [],
    ),
  );

  const inForce = await readRulesInForce(db);

  return inForce.flatMap((entry) => {
    const rule = entry.rule.rule;
    const card = rule.lift === undefined ? undefined : cards.get(rule.lift.budget);
    const isExpired = rule.expires !== undefined && Date.parse(rule.expires) <= nowMs;

    if (rule.lift === undefined || card === undefined || rule.outcome !== 'allow' || isExpired) {
      return [];
    }

    return [
      { card, merchants: [...(rule.destinations ?? [])], perActionDollars: rule.lift.perAction },
    ];
  });
}
