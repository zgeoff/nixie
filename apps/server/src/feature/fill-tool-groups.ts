import { callToolGroup } from '@heynixie/calls';
import type { ToolGroup } from '@heynixie/tools/groups';
import { featureToolGroups } from '@heynixie/tools/groups';

interface ToolGroupsConfig {
  readonly voice?: unknown;
  readonly wallet?: unknown;
}

const walletToolGroup: ToolGroup = {
  id: 'wallet',
  names: ['wallet.'],
  buildText: () => 'your payment cards in the vault, to see their budgets and purchases.',
};

// Fills the tool groups that the features add to the prompt, and leaves out those of a feature that
// is off. It runs before any part starts, because the first turn reads the groups.
export function fillToolGroups(config: ToolGroupsConfig): void {
  featureToolGroups.set([
    ...(config.voice === undefined ? [] : [callToolGroup]),
    ...(config.wallet === undefined ? [] : [walletToolGroup]),
  ]);
}
