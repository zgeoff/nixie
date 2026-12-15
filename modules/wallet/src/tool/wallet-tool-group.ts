import type { ToolGroup } from '@heynixie/tools/groups';

export const walletToolGroup: ToolGroup = {
  id: 'wallet',
  names: ['wallet.'],
  buildText: () => 'your payment cards in the vault, to see their budgets and purchases.',
};
