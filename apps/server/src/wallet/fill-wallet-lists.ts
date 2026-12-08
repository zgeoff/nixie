import { actionSettlers } from '@heynixie/actions';
import { featureBudgets } from '@heynixie/policy/budget';
import { cardBudgetPrefix } from '@heynixie/vault';

// Fills the core lists that the wallet adds to, and empties them when it is off. The start of a
// card's budget ID stays reserved either way. It runs before any part starts, because the
// definitions seed reads the lists.
export function fillWalletLists(): void {
  featureBudgets.clear();
  actionSettlers.clear();
  featureBudgets.reservePrefix(cardBudgetPrefix);
}
