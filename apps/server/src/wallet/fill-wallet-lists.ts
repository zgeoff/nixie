import { actionSettlers } from '@heynixie/actions';
import { featureBudgets } from '@heynixie/policy/budget';
import type { ToolGroup } from '@heynixie/tools/groups';
import { featureToolGroups } from '@heynixie/tools/groups';
import { cardBudgetPrefix } from '@heynixie/vault';

interface WalletListsConfig {
  readonly wallet?: unknown;
}

const walletToolGroup: ToolGroup = {
  id: 'wallet',
  names: ['wallet.'],
  buildText: () => 'your payment cards in the vault, to see their budgets and purchases.',
};

// Fills the core lists that the wallet adds to, and empties them when it is off. The start of a
// card's budget ID stays reserved either way. It runs before any part starts, because the
// definitions seed reads the lists.
export function fillWalletLists(config: WalletListsConfig): void {
  featureBudgets.clear();
  actionSettlers.clear();
  featureBudgets.reservePrefix(cardBudgetPrefix);

  const groups = config.wallet === undefined ? [] : [walletToolGroup];

  featureToolGroups.set(groups);
}
