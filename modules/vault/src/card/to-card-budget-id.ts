// The name of a card's own spend budget in the ledger
export function toCardBudgetID(account: string): string {
  return `card-${account}`;
}
