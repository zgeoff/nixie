interface BudgetedEntry {
  readonly kind: string;
  readonly account: string;
}

// A card's monthly limit as dollars with cents, or null for an entry that is no card or no limit
export function formatMonthlyBudget(
  entry: BudgetedEntry,
  budgets: ReadonlyMap<string, number> | null,
): string | null {
  const micros = entry.kind === 'card' ? budgets?.get(entry.account) : undefined;

  return micros === undefined ? null : (micros / 1_000_000).toFixed(2);
}
