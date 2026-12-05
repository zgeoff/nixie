import { cardBudgetPrefix } from './constants';

// The name of a card's own spend budget in the ledger
export function toCardBudgetID(account: string): string {
  return `${cardBudgetPrefix}${account}`;
}
