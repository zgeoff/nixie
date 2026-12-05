import { featureBudgets } from '@heynixie/policy/budget';

// Empties the list of budgets that features fill, so a server starts with none and the wallet adds
// its own once it starts. It runs before any part starts, because the definitions seed reads the
// list.
export function fillWalletLists(): void {
  featureBudgets.clear();
}
